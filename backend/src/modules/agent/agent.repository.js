import { mapRow, mapRows } from "../../lib/case.js";

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Compute today's completed cash-in/cash-out volumes and count for one float wallet (Dhaka timezone).
export async function findAgentTodayStats(executor, floatWalletId) {
  const [rows] = await executor.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN tt.code = 'CASH_IN'  THEN t.amount ELSE 0.00 END), 0.00) AS today_cash_in,
       COALESCE(SUM(CASE WHEN tt.code = 'CASH_OUT' THEN t.amount ELSE 0.00 END), 0.00) AS today_cash_out,
       COUNT(*) AS today_txn_count
     FROM ledger_accounts la
     JOIN transfer_details td
       ON td.source_account_id = la.ledger_account_id
       OR td.destination_account_id = la.ledger_account_id
     JOIN transactions t
       ON t.transaction_id = td.transaction_id
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE la.wallet_id = ?
       AND t.status = 'COMPLETED'
       AND tt.code <> 'REVERSAL'
       AND t.completed_at >= CURDATE()`,
    [floatWalletId],
  );

  const row = mapRow(rows[0]);

  return {
    todayCashIn: row.todayCashIn ?? "0.00",
    todayCashOut: row.todayCashOut ?? "0.00",
    todayTxnCount: Number(row.todayTxnCount ?? 0),
  };
}

// Paginated transaction history involving the agent's float wallet.
export async function listAgentTransactions(
  executor,
  { floatWalletId, type, status, from, to, search, pageSize, offset },
) {
  const conditions = [
    "(td.source_account_id = float_la.ledger_account_id OR td.destination_account_id = float_la.ledger_account_id)",
  ];
  const params = [floatWalletId];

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
    FROM ledger_accounts float_la
    JOIN transfer_details td
      ON td.source_account_id = float_la.ledger_account_id
      OR td.destination_account_id = float_la.ledger_account_id
    JOIN transactions t
      ON t.transaction_id = td.transaction_id
    JOIN transaction_types tt
      ON tt.type_id = t.type_id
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
     WHERE float_la.wallet_id = ?
       AND ${whereClause}`,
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
     WHERE float_la.wallet_id = ?
       AND ${whereClause}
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
