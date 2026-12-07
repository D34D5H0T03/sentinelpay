import { mapRow, mapRows } from "../../lib/case.js";

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Compute the fee directly via the database's single-source-of-truth SQL function.
export async function quoteFee(executor, typeCode, amount) {
  const [rows] = await executor.execute("SELECT fn_quote_fee(?, ?) AS fee", [
    typeCode,
    amount,
  ]);

  return rows[0]?.fee ?? "0.00";
}

// Fetch one transaction with party references, holder names, and reversal link.
export async function findTransactionById(executor, transactionId) {
  const [rows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.initiated_by_user_id,
       t.idempotency_key,
       t.status,
       t.amount,
       t.fee_amount,
       t.failure_reason,
       t.reversal_of_transaction_id,
       rev.transaction_id AS reversed_by_transaction_id,
       t.created_at,
       t.completed_at,
       td.note,
       src_la.wallet_id AS source_wallet_id,
       src_w.holder_id  AS source_holder_id,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(src_h.full_name, src_la.name)        AS source_holder,
       dst_la.wallet_id AS dest_wallet_id,
       dst_w.holder_id  AS dest_holder_id,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref,
       COALESCE(dst_h.full_name, dst_la.name)        AS dest_holder,
       rev.transaction_id AS linked_reversal_id,
       rev.reference_no   AS linked_reversal_ref
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     LEFT JOIN transfer_details td
       ON td.transaction_id = t.transaction_id
     LEFT JOIN ledger_accounts src_la
       ON src_la.ledger_account_id = td.source_account_id
     LEFT JOIN wallets src_w
       ON src_w.wallet_id = src_la.wallet_id
     LEFT JOIN account_holders src_h
       ON src_h.holder_id = src_w.holder_id
     LEFT JOIN ledger_accounts dst_la
       ON dst_la.ledger_account_id = td.destination_account_id
     LEFT JOIN wallets dst_w
       ON dst_w.wallet_id = dst_la.wallet_id
     LEFT JOIN account_holders dst_h
       ON dst_h.holder_id = dst_w.holder_id
     LEFT JOIN transactions rev
       ON (t.status = 'REVERSED' AND rev.reversal_of_transaction_id = t.transaction_id)
       OR (tt.code = 'REVERSAL' AND rev.transaction_id = t.reversal_of_transaction_id)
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
    typeCode: row.typeCode,
    initiatedByUserId: Number(row.initiatedByUserId),
    idempotencyKey: row.idempotencyKey,
    status: row.status,
    amount: row.amount,
    feeAmount: row.feeAmount,
    failureReason: row.failureReason,
    reversalOfTransactionId:
      row.reversalOfTransactionId !== null
        ? Number(row.reversalOfTransactionId)
        : null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
    note: row.note ?? null,
    sourceWalletId:
      row.sourceWalletId !== null ? Number(row.sourceWalletId) : null,
    sourceHolderId:
      row.sourceHolderId !== null ? Number(row.sourceHolderId) : null,
    sourceRef: row.sourceRef ?? null,
    sourceHolder: row.sourceHolder ?? null,
    destWalletId: row.destWalletId !== null ? Number(row.destWalletId) : null,
    destHolderId: row.destHolderId !== null ? Number(row.destHolderId) : null,
    destRef: row.destRef ?? null,
    destHolder: row.destHolder ?? null,
    reversedByTransactionId:
      row.status === "REVERSED" && row.linkedReversalId !== null
        ? Number(row.linkedReversalId)
        : null,
    reversalTransaction:
      row.linkedReversalId !== null
        ? {
            transactionId: Number(row.linkedReversalId),
            referenceNo: row.linkedReversalRef,
          }
        : null,
  };
}

// Fetch the automatic trigger-recorded status timeline for a transaction.
export async function findTransactionStatusHistory(executor, transactionId) {
  const [rows] = await executor.execute(
    `SELECT
       history_id,
       from_status,
       to_status,
       changed_at,
       reason
     FROM transaction_status_history
     WHERE transaction_id = ?
     ORDER BY changed_at ASC, history_id ASC`,
    [transactionId],
  );

  return mapRows(rows).map((row) => ({
    historyId: Number(row.historyId),
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    changedAt: row.changedAt,
    reason: row.reason ?? null,
  }));
}

// Used to verify whether a FRAUD_ANALYST may read a transaction via an alerted wallet.
export async function isAnyWalletAlerted(executor, walletIds) {
  if (!Array.isArray(walletIds) || walletIds.length === 0) {
    return false;
  }

  const placeholders = walletIds.map(() => "?").join(", ");
  const [rows] = await executor.execute(
    `SELECT 1 AS found
     FROM risk_alerts
     WHERE wallet_id IN (${placeholders})
     LIMIT 1`,
    walletIds,
  );

  return rows.length > 0;
}

// Paginated transaction history scoped to the customer's initiated requests or owned wallets.
export async function listTransactionsForCustomer(
  executor,
  {
    userId,
    holderId,
    walletId,
    type,
    status,
    from,
    to,
    search,
    pageSize,
    offset,
  },
) {
  const conditions = [
    "(t.initiated_by_user_id = ? OR src_w.holder_id = ? OR dst_w.holder_id = ?)",
  ];
  const params = [userId, holderId, holderId];

  if (walletId) {
    conditions.push("(src_w.wallet_id = ? OR dst_w.wallet_id = ?)");
    params.push(walletId, walletId);
  }

  if (type) {
    conditions.push("tt.code = ?");
    params.push(type);
  }

  if (status) {
    conditions.push("t.status = ?");
    params.push(status);
  }

  if (from) {
    conditions.push(
      "COALESCE(t.completed_at, t.created_at) >= CONCAT(?, ' 00:00:00')",
    );
    params.push(from);
  }

  if (to) {
    conditions.push(
      "COALESCE(t.completed_at, t.created_at) < DATE_ADD(?, INTERVAL 1 DAY)",
    );
    params.push(to);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      "(t.reference_no LIKE ? ESCAPE '\\\\' OR COALESCE(src_w.wallet_no, src_la.system_code) LIKE ? ESCAPE '\\\\' OR COALESCE(dst_w.wallet_no, dst_la.system_code) LIKE ? ESCAPE '\\\\')",
    );
    params.push(likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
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
    LEFT JOIN transactions rev
      ON t.status = 'REVERSED'
     AND rev.reversal_of_transaction_id = t.transaction_id
  `;

  const [countRows] = await executor.execute(
    `SELECT COUNT(*) AS total
     ${fromAndJoins}
     WHERE ${whereClause}`,
    params,
  );

  const total = Number(countRows[0].total);

  if (total === 0) {
    return { items: [], total: 0 };
  }

  const [rows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.status,
       t.amount,
       t.fee_amount,
       t.failure_reason,
       t.reversal_of_transaction_id,
       rev.transaction_id AS reversed_by_transaction_id,
       t.created_at,
       t.completed_at,
       td.note,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY t.created_at DESC, t.transaction_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items = mapRows(rows).map((row) => ({
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    typeCode: row.typeCode,
    status: row.status,
    amount: row.amount,
    feeAmount: row.feeAmount,
    failureReason: row.failureReason,
    reversalOfTransactionId:
      row.reversalOfTransactionId !== null
        ? Number(row.reversalOfTransactionId)
        : null,
    reversedByTransactionId:
      row.reversedByTransactionId !== null
        ? Number(row.reversedByTransactionId)
        : null,
    sourceRef: row.sourceRef ?? null,
    destRef: row.destRef ?? null,
    note: row.note ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  }));

  return { items, total };
}
