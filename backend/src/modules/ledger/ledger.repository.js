import { getConnection } from "../../config/db.js";
import { mapRow } from "../../lib/case.js";

function isDeadlockError(error) {
  return (
    error?.code === "ER_LOCK_DEADLOCK" ||
    error?.errno === 1213 ||
    (typeof error?.message === "string" &&
      error.message.toLowerCase().includes("deadlock"))
  );
}

async function runPostTransferOnce({
  type,
  userId,
  idempotencyKey,
  sourceRef,
  destRef,
  amount,
  note,
}) {
  const connection = await getConnection();

  try {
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
  } finally {
    connection.release();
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
  const params = {
    type,
    userId,
    idempotencyKey,
    sourceRef,
    destRef,
    amount,
    note,
  };

  try {
    return await runPostTransferOnce(params);
  } catch (error) {
    if (isDeadlockError(error)) {
      return runPostTransferOnce(params);
    }

    throw error;
  }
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
