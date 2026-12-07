import { getConnection } from "../../config/db.js";
import { mapRow, mapRows } from "../../lib/case.js";

function isDeadlockError(error) {
  return (
    error?.code === "ER_LOCK_DEADLOCK" ||
    error?.errno === 1213 ||
    (typeof error?.message === "string" &&
      error.message.toLowerCase().includes("deadlock"))
  );
}

async function runWithConnectionAndDeadlockRetry(work) {
  const executeOnce = async () => {
    const connection = await getConnection();

    try {
      return await work(connection);
    } finally {
      connection.release();
    }
  };

  try {
    return await executeOnce();
  } catch (error) {
    if (isDeadlockError(error)) {
      return executeOnce();
    }

    throw error;
  }
}

/**
 * Invoke sp_post_transfer outside any caller transaction on one dedicated
 * connection and return { txnId, result, message }.
 *
 * Retries once if the driver surfaces an uncaught deadlock error.
 */
export async function callPostTransfer({
  type,
  userId,
  idempotencyKey,
  sourceRef,
  destRef,
  amount,
  note = null,
}) {
  return runWithConnectionAndDeadlockRetry(async (connection) => {
    // Execute CALL and read session OUT variables on the exact same connection
    // because @txn_id, @result, and @message are connection-scoped in MySQL.
    await connection.execute(
      "CALL sp_post_transfer(?, ?, ?, ?, ?, ?, ?, @txn_id, @result, @message)",
      [type, userId, idempotencyKey, sourceRef, destRef, amount, note],
    );

    const [rows] = await connection.query(
      "SELECT @txn_id AS txnId, @result AS result, @message AS message",
    );

    const row = rows[0] ?? {};

    return {
      txnId:
        row.txnId !== null && row.txnId !== undefined
          ? Number(row.txnId)
          : null,
      result: row.result ?? "FAILED",
      message: row.message ?? "UNKNOWN_ERROR",
    };
  });
}

/**
 * Invoke sp_reverse_transaction outside any caller transaction on one dedicated
 * connection and return { reversalTxnId, result, message }.
 *
 * Retries once if the driver surfaces an uncaught deadlock error.
 */
export async function callReverseTransaction({
  originalTxnId,
  adminUserId,
  reason,
}) {
  return runWithConnectionAndDeadlockRetry(async (connection) => {
    await connection.execute(
      "CALL sp_reverse_transaction(?, ?, ?, @reversal_txn_id, @result, @message)",
      [originalTxnId, adminUserId, reason],
    );

    const [rows] = await connection.query(
      "SELECT @reversal_txn_id AS reversalTxnId, @result AS result, @message AS message",
    );

    const row = rows[0] ?? {};

    return {
      reversalTxnId:
        row.reversalTxnId !== null && row.reversalTxnId !== undefined
          ? Number(row.reversalTxnId)
          : null,
      result: row.result ?? "FAILED",
      message: row.message ?? "UNKNOWN_ERROR",
    };
  });
}

// Fetch the reversal confirmation summary immediately after sp_reverse_transaction commits.
export async function findReversalReceiptByTxnId(executor, reversalTxnId) {
  const [rows] = await executor.execute(
    `SELECT
       rev.transaction_id AS reversal_transaction_id,
       rev.reference_no,
       rev.reversal_of_transaction_id AS original_transaction_id,
       orig.status AS original_status,
       rev.amount,
       rev.fee_amount AS fee_refunded,
       rev.created_at
     FROM transactions rev
     JOIN transactions orig
       ON orig.transaction_id = rev.reversal_of_transaction_id
     WHERE rev.transaction_id = ?
     LIMIT 1`,
    [reversalTxnId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    reversalTransactionId: Number(row.reversalTransactionId),
    referenceNo: row.referenceNo,
    originalTransactionId: Number(row.originalTransactionId),
    originalStatus: row.originalStatus,
    amount: row.amount,
    feeRefunded: row.feeRefunded,
    createdAt: row.createdAt,
  };
}

// Read-only join across transactions/transfer_details/wallets to build the
// canonical posting receipt right after sp_post_transfer finishes.
export async function findPostingReceiptByTxnId(executor, transactionId) {
  const [rows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.status,
       t.amount,
       t.fee_amount,
       t.failure_reason,
       t.created_at,
       t.completed_at,
       td.note,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     LEFT JOIN transfer_details td
       ON td.transaction_id = t.transaction_id
     LEFT JOIN ledger_accounts src_la
       ON src_la.ledger_account_id = td.source_account_id
     LEFT JOIN wallets src_w
       ON src_w.wallet_id = src_la.wallet_id
     LEFT JOIN ledger_accounts dst_la
       ON dst_la.ledger_account_id = td.destination_account_id
     LEFT JOIN wallets dst_w
       ON dst_w.wallet_id = dst_la.wallet_id
     WHERE t.transaction_id = ?
     LIMIT 1`,
    [transactionId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    type: row.typeCode,
    status: row.status,
    amount: row.amount,
    fee: row.feeAmount,
    failureReason: row.failureReason,
    sourceRef: row.sourceRef ?? null,
    destRef: row.destRef ?? null,
    note: row.note ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}

// List all ledger accounts with derived balances, placing SYSTEM accounts first.
export async function listLedgerAccounts(executor) {
  const [rows] = await executor.execute(
    `SELECT
       vb.ledger_account_id,
       la.account_kind,
       la.wallet_id,
       la.system_code,
       la.name,
       w.wallet_no,
       la.allow_negative,
       vb.balance
     FROM v_ledger_balances vb
     JOIN ledger_accounts la
       ON la.ledger_account_id = vb.ledger_account_id
     LEFT JOIN wallets w
       ON w.wallet_id = la.wallet_id
     ORDER BY (la.account_kind = 'SYSTEM') DESC, la.ledger_account_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    ledgerAccountId: Number(row.ledgerAccountId),
    accountKind: row.accountKind,
    walletId: row.walletId !== null ? Number(row.walletId) : null,
    systemCode: row.systemCode ?? null,
    name: row.name,
    walletNo: row.walletNo ?? null,
    allowNegative: Boolean(row.allowNegative),
    balance: row.balance,
  }));
}

// Fetch one journal header by numeric journal_id or by transaction reference_no.
export async function findLedgerJournalByIdOrRef(executor, identifier) {
  const isNumeric = /^[1-9]\d*$/.test(identifier);
  const whereClause = isNumeric ? "j.journal_id = ?" : "t.reference_no = ?";
  const param = isNumeric ? Number(identifier) : identifier;

  const [rows] = await executor.execute(
    `SELECT
       j.journal_id,
       j.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       j.status,
       j.posted_at,
       j.description
     FROM ledger_journals j
     JOIN transactions t
       ON t.transaction_id = j.transaction_id
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE ${whereClause}
     LIMIT 1`,
    [param],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    journalId: Number(row.journalId),
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    typeCode: row.typeCode,
    status: row.status,
    postedAt: row.postedAt,
    description: row.description,
  };
}

// Fetch all immutable debit/credit lines belonging to a journal.
export async function listJournalEntries(executor, journalId) {
  const [rows] = await executor.execute(
    `SELECT
       e.entry_id,
       e.ledger_account_id,
       la.account_kind,
       la.name AS account_name,
       COALESCE(w.wallet_no, la.system_code) AS account_ref,
       e.side,
       e.amount,
       e.created_at
     FROM ledger_entries e
     JOIN ledger_accounts la
       ON la.ledger_account_id = e.ledger_account_id
     LEFT JOIN wallets w
       ON w.wallet_id = la.wallet_id
     WHERE e.journal_id = ?
     ORDER BY e.entry_id ASC`,
    [journalId],
  );

  return mapRows(rows).map((row) => ({
    entryId: Number(row.entryId),
    ledgerAccountId: Number(row.ledgerAccountId),
    accountKind: row.accountKind,
    accountName: row.accountName,
    accountRef: row.accountRef,
    side: row.side,
    amount: row.amount,
    debit: row.side === "DEBIT" ? row.amount : null,
    credit: row.side === "CREDIT" ? row.amount : null,
    createdAt: row.createdAt,
  }));
}
