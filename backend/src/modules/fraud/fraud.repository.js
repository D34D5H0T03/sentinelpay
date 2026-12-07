import { getConnection } from "../../config/db.js";
import { mapRow, mapRows } from "../../lib/case.js";

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function mapAlertRow(row) {
  return {
    alertId: Number(row.alertId),
    ruleId: Number(row.ruleId),
    ruleCode: row.ruleCode,
    ruleDescription: row.ruleDescription,
    severity: row.severity,
    walletId: Number(row.walletId),
    walletNo: row.walletNo,
    triggeringTransactionId:
      row.triggeringTransactionId !== null
        ? Number(row.triggeringTransactionId)
        : null,
    caseId: row.caseId !== null ? Number(row.caseId) : null,
    caseNo: row.caseNo ?? null,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    status: row.status,
    details: row.details ?? null,
    createdAt: row.createdAt,
  };
}

// Execute sp_run_fraud_rules(asOf, @alerts_created) on a single pooled connection.
export async function callRunFraudRules(asOf = null) {
  const connection = await getConnection();

  try {
    await connection.execute("CALL sp_run_fraud_rules(?, @alerts_created)", [
      asOf,
    ]);

    const [rows] = await connection.query(
      "SELECT @alerts_created AS alertsCreated",
    );

    return Number(rows[0]?.alertsCreated ?? 0);
  } finally {
    connection.release();
  }
}

// Paginated alerts list with optional rule, severity, status, date, and wallet/detail filters.
export async function listAlerts(
  executor,
  { status, rule, severity, from, to, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (status) {
    conditions.push("a.status = ?");
    params.push(status);
  }

  if (rule) {
    conditions.push("rr.rule_code = ?");
    params.push(rule);
  }

  if (severity) {
    conditions.push("rr.severity = ?");
    params.push(severity);
  }

  if (from) {
    conditions.push("a.created_at >= CONCAT(?, ' 00:00:00')");
    params.push(from);
  }

  if (to) {
    conditions.push("a.created_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(to);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      "(w.wallet_no LIKE ? ESCAPE '\\\\' OR COALESCE(a.details, '') LIKE ? ESCAPE '\\\\')",
    );
    params.push(likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM risk_alerts a
    JOIN risk_rules rr
      ON rr.rule_id = a.rule_id
    JOIN wallets w
      ON w.wallet_id = a.wallet_id
    LEFT JOIN fraud_cases fc
      ON fc.case_id = a.case_id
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
       a.alert_id,
       a.rule_id,
       rr.rule_code,
       rr.description AS rule_description,
       rr.severity,
       a.wallet_id,
       w.wallet_no,
       a.triggering_transaction_id,
       a.case_id,
       fc.case_no,
       a.window_start,
       a.window_end,
       a.status,
       a.details,
       a.created_at
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY a.created_at DESC, a.alert_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  return {
    items: mapRows(rows).map(mapAlertRow),
    total,
  };
}

// Fetch one alert together with rule metadata and wallet/holder context.
export async function findAlertDetailById(
  executor,
  alertId,
  { forUpdate = false } = {},
) {
  const lockClause = forUpdate ? "FOR UPDATE OF a" : "";

  const [rows] = await executor.execute(
    `SELECT
       a.alert_id,
       a.rule_id,
       rr.rule_code,
       rr.description AS rule_description,
       rr.severity,
       a.wallet_id,
       w.wallet_no,
       w.status AS wallet_status,
       vb.balance AS wallet_balance,
       h.full_name AS holder_name,
       u.phone AS holder_phone,
       h.kyc_status,
       a.triggering_transaction_id,
       a.case_id,
       fc.case_no,
       a.window_start,
       a.window_end,
       a.status,
       a.details,
       a.created_at
     FROM risk_alerts a
     JOIN risk_rules rr
       ON rr.rule_id = a.rule_id
     JOIN wallets w
       ON w.wallet_id = a.wallet_id
     JOIN v_wallet_balances vb
       ON vb.wallet_id = w.wallet_id
     JOIN account_holders h
       ON h.holder_id = w.holder_id
     JOIN app_users u
       ON u.user_id = h.user_id
     LEFT JOIN fraud_cases fc
       ON fc.case_id = a.case_id
     WHERE a.alert_id = ?
     LIMIT 1
     ${lockClause}`,
    [alertId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    ...mapAlertRow(row),
    wallet: {
      walletId: Number(row.walletId),
      walletNo: row.walletNo,
      status: row.walletStatus,
      balance: row.walletBalance,
      holderName: row.holderName,
      holderPhone: row.holderPhone,
      kycStatus: row.kycStatus,
    },
  };
}

// Fetch completed/reversed transfers touching the alerted wallet inside [windowStart, windowEnd].
export async function listWindowTransactionsForWallet(
  executor,
  { walletId, windowStart, windowEnd },
) {
  const [rows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.status,
       t.amount,
       t.fee_amount,
       t.created_at,
       t.completed_at,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref
     FROM ledger_accounts target_la
     JOIN transfer_details td
       ON td.source_account_id = target_la.ledger_account_id
       OR td.destination_account_id = target_la.ledger_account_id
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
     WHERE target_la.wallet_id = ?
       AND t.status IN ('COMPLETED', 'REVERSED')
       AND tt.code <> 'REVERSAL'
       AND t.completed_at >= ?
       AND t.completed_at <= ?
     ORDER BY t.completed_at ASC, t.transaction_id ASC`,
    [walletId, windowStart, windowEnd],
  );

  return mapRows(rows).map((row) => ({
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    typeCode: row.typeCode,
    status: row.status,
    amount: row.amount,
    feeAmount: row.feeAmount,
    sourceRef: row.sourceRef ?? null,
    destRef: row.destRef ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  }));
}

export async function updateAlertStatusRow(executor, alertId, status) {
  await executor.execute(
    `UPDATE risk_alerts
     SET status = ?
     WHERE alert_id = ?`,
    [status, alertId],
  );
}
