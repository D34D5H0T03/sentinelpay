import crypto from "node:crypto";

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

function mapCaseHeaderRow(row) {
  return {
    caseId: Number(row.caseId),
    caseNo: row.caseNo,
    assignedAnalystId:
      row.assignedAnalystId !== null ? Number(row.assignedAnalystId) : null,
    assignedAnalystPhone: row.assignedAnalystPhone ?? null,
    assignedAnalystName: row.assignedAnalystName ?? null,
    status: row.status,
    outcome: row.outcome ?? null,
    openedAt: row.openedAt,
    closedAt: row.closedAt ?? null,
  };
}

// Paginated investigation cases list with batch-loaded alert IDs (no N+1 queries).
export async function listCases(
  executor,
  { status, outcome, assignedAnalystId, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (status) {
    conditions.push("fc.status = ?");
    params.push(status);
  }

  if (outcome) {
    conditions.push("fc.outcome = ?");
    params.push(outcome);
  }

  if (assignedAnalystId) {
    conditions.push("fc.assigned_analyst_id = ?");
    params.push(assignedAnalystId);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push("fc.case_no LIKE ? ESCAPE '\\\\'");
    params.push(likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM fraud_cases fc
    LEFT JOIN app_users au
      ON au.user_id = fc.assigned_analyst_id
    LEFT JOIN account_holders ah
      ON ah.user_id = au.user_id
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
       fc.case_id,
       fc.case_no,
       fc.assigned_analyst_id,
       au.phone AS assigned_analyst_phone,
       COALESCE(ah.full_name, au.email, au.phone) AS assigned_analyst_name,
       fc.status,
       fc.outcome,
       fc.opened_at,
       fc.closed_at
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY fc.opened_at DESC, fc.case_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const mappedCases = mapRows(rows).map(mapCaseHeaderRow);
  const caseIds = mappedCases.map((item) => item.caseId);
  const placeholders = caseIds.map(() => "?").join(", ");

  const [alertLinkRows] = await executor.execute(
    `SELECT case_id, alert_id
     FROM risk_alerts
     WHERE case_id IN (${placeholders})
     ORDER BY alert_id ASC`,
    caseIds,
  );

  const alertIdsByCase = new Map();
  for (const linkRow of mapRows(alertLinkRows)) {
    const cId = Number(linkRow.caseId);
    if (!alertIdsByCase.has(cId)) {
      alertIdsByCase.set(cId, []);
    }
    alertIdsByCase.get(cId).push(Number(linkRow.alertId));
  }

  const items = mappedCases.map((item) => {
    const alertIds = alertIdsByCase.get(item.caseId) ?? [];
    return {
      ...item,
      alertIds,
      alertCount: alertIds.length,
    };
  });

  return { items, total };
}

export async function findCaseById(
  executor,
  caseId,
  { forUpdate = false } = {},
) {
  const lockClause = forUpdate ? "FOR UPDATE OF fc" : "";

  const [rows] = await executor.execute(
    `SELECT
       fc.case_id,
       fc.case_no,
       fc.assigned_analyst_id,
       au.phone AS assigned_analyst_phone,
       COALESCE(ah.full_name, au.email, au.phone) AS assigned_analyst_name,
       fc.status,
       fc.outcome,
       fc.opened_at,
       fc.closed_at
     FROM fraud_cases fc
     LEFT JOIN app_users au
       ON au.user_id = fc.assigned_analyst_id
     LEFT JOIN account_holders ah
       ON ah.user_id = au.user_id
     WHERE fc.case_id = ?
     LIMIT 1
     ${lockClause}`,
    [caseId],
  );

  if (rows.length === 0) {
    return null;
  }

  return mapCaseHeaderRow(mapRow(rows[0]));
}

export async function listAlertsForCase(executor, caseId) {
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
     FROM risk_alerts a
     JOIN risk_rules rr
       ON rr.rule_id = a.rule_id
     JOIN wallets w
       ON w.wallet_id = a.wallet_id
     JOIN fraud_cases fc
       ON fc.case_id = a.case_id
     WHERE a.case_id = ?
     ORDER BY a.alert_id ASC`,
    [caseId],
  );

  return mapRows(rows).map(mapAlertRow);
}

export async function listEventsForCase(executor, caseId) {
  const [rows] = await executor.execute(
    `SELECT
       ce.event_id,
       ce.case_id,
       ce.actor_user_id,
       u.phone AS actor_phone,
       COALESCE(h.full_name, u.email, u.phone) AS actor_name,
       ce.event_type,
       ce.body,
       ce.created_at
     FROM case_events ce
     JOIN app_users u
       ON u.user_id = ce.actor_user_id
     LEFT JOIN account_holders h
       ON h.user_id = u.user_id
     WHERE ce.case_id = ?
     ORDER BY ce.created_at ASC, ce.event_id ASC`,
    [caseId],
  );

  return mapRows(rows).map((row) => ({
    eventId: Number(row.eventId),
    caseId: Number(row.caseId),
    actorUserId: Number(row.actorUserId),
    actorPhone: row.actorPhone,
    actorName: row.actorName,
    eventType: row.eventType,
    body: row.body,
    createdAt: row.createdAt,
  }));
}

export async function lockAlertsByIds(executor, alertIds) {
  const placeholders = alertIds.map(() => "?").join(", ");
  const [rows] = await executor.execute(
    `SELECT alert_id, status, case_id
     FROM risk_alerts
     WHERE alert_id IN (${placeholders})
     ORDER BY alert_id ASC
     FOR UPDATE`,
    alertIds,
  );

  return mapRows(rows).map((row) => ({
    alertId: Number(row.alertId),
    status: row.status,
    caseId: row.caseId !== null ? Number(row.caseId) : null,
  }));
}

export async function findActiveFraudAnalystById(executor, userId) {
  const [rows] = await executor.execute(
    `SELECT
       u.user_id,
       u.phone,
       COALESCE(h.full_name, u.email, u.phone) AS name
     FROM app_users u
     JOIN user_roles ur
       ON ur.user_id = u.user_id
     JOIN roles r
       ON r.role_id = ur.role_id
      AND r.role_name = 'FRAUD_ANALYST'
     LEFT JOIN account_holders h
       ON h.user_id = u.user_id
     WHERE u.user_id = ?
       AND u.status = 'ACTIVE'
     LIMIT 1`,
    [userId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);
  return {
    userId: Number(row.userId),
    phone: row.phone,
    name: row.name,
  };
}

export async function insertFraudCase(
  executor,
  { dhakaYear, assignedAnalystId = null },
) {
  const tempNo = `TMP-${crypto.randomUUID().slice(0, 12)}`;
  const [insertRes] = await executor.execute(
    `INSERT INTO fraud_cases (case_no, assigned_analyst_id, status)
     VALUES (?, ?, 'OPEN')`,
    [tempNo, assignedAnalystId],
  );

  const caseId = Number(insertRes.insertId);
  const caseNo = `CASE-${dhakaYear}-${String(caseId).padStart(4, "0")}`;

  await executor.execute(
    `UPDATE fraud_cases
     SET case_no = ?
     WHERE case_id = ?`,
    [caseNo, caseId],
  );

  return { caseId, caseNo };
}

export async function linkAlertsToCase(executor, caseId, alertIds) {
  const placeholders = alertIds.map(() => "?").join(", ");
  await executor.execute(
    `UPDATE risk_alerts
     SET status = 'IN_CASE',
         case_id = ?
     WHERE alert_id IN (${placeholders})`,
    [caseId, ...alertIds],
  );
}

export async function insertCaseEvent(
  executor,
  { caseId, actorUserId, eventType, body },
) {
  const [result] = await executor.execute(
    `INSERT INTO case_events (case_id, actor_user_id, event_type, body)
     VALUES (?, ?, ?, ?)`,
    [caseId, actorUserId, eventType, body],
  );

  return Number(result.insertId);
}

export async function updateCaseAssignmentAndStatus(
  executor,
  caseId,
  { assignedAnalystId, status },
) {
  await executor.execute(
    `UPDATE fraud_cases
     SET assigned_analyst_id = ?,
         status = ?
     WHERE case_id = ?`,
    [assignedAnalystId, status, caseId],
  );
}

export async function closeCaseRow(executor, caseId, outcome) {
  await executor.execute(
    `UPDATE fraud_cases
     SET status = 'CLOSED',
         outcome = ?,
         closed_at = NOW()
     WHERE case_id = ?`,
    [outcome, caseId],
  );
}

export async function resolveAlertsForClosedCase(
  executor,
  caseId,
  alertStatus,
) {
  await executor.execute(
    `UPDATE risk_alerts
     SET status = ?
     WHERE case_id = ?
       AND status = 'IN_CASE'`,
    [alertStatus, caseId],
  );
}

export async function findAlertsByRule(executor) {
  const [rows] = await executor.execute(
    `SELECT
       rr.rule_id,
       rr.rule_code,
       rr.description,
       rr.severity,
       COUNT(a.alert_id) AS alert_count
     FROM risk_rules rr
     LEFT JOIN risk_alerts a
       ON a.rule_id = rr.rule_id
     GROUP BY rr.rule_id, rr.rule_code, rr.description, rr.severity
     ORDER BY rr.rule_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    ruleId: Number(row.ruleId),
    ruleCode: row.ruleCode,
    description: row.description,
    severity: row.severity,
    count: Number(row.alertCount ?? 0),
  }));
}

export async function findAlertsPerDay(executor, { from, to }) {
  const [rows] = await executor.execute(
    `SELECT
       DATE_FORMAT(created_at, '%Y-%m-%d') AS alert_date,
       COUNT(*) AS alert_count
     FROM risk_alerts
     WHERE created_at >= CONCAT(?, ' 00:00:00')
       AND created_at < DATE_ADD(?, INTERVAL 1 DAY)
     GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d')
     ORDER BY alert_date ASC`,
    [from, to],
  );

  return mapRows(rows).map((row) => ({
    date: row.alertDate,
    alerts: Number(row.alertCount ?? 0),
  }));
}

export async function findFalsePositiveStatsByRule(executor) {
  const [rows] = await executor.execute(
    `SELECT
       rr.rule_code,
       rr.description,
       COUNT(a.alert_id) AS total_alerts,
       COALESCE(SUM(CASE WHEN a.status = 'DISMISSED' THEN 1 ELSE 0 END), 0) AS false_positives
     FROM risk_rules rr
     LEFT JOIN risk_alerts a
       ON a.rule_id = rr.rule_id
     GROUP BY rr.rule_id, rr.rule_code, rr.description
     ORDER BY rr.rule_id ASC`,
  );

  return mapRows(rows).map((row) => {
    const total = Number(row.totalAlerts ?? 0);
    const falsePositives = Number(row.falsePositives ?? 0);
    const fpRate =
      total > 0 ? `${((falsePositives / total) * 100).toFixed(1)}%` : "0.0%";

    return {
      ruleCode: row.ruleCode,
      description: row.description,
      total,
      falsePositives,
      fpRate,
    };
  });
}

export async function findAnalystCaseWorkload(executor) {
  const [rows] = await executor.execute(
    `SELECT
       u.user_id AS analyst_id,
       COALESCE(h.full_name, u.email, u.phone) AS name,
       u.phone,
       u.email,
       u.status,
       COALESCE(SUM(CASE WHEN fc.status IN ('OPEN', 'INVESTIGATING') THEN 1 ELSE 0 END), 0) AS open_cases,
       COALESCE(SUM(CASE WHEN fc.status = 'CLOSED' THEN 1 ELSE 0 END), 0) AS closed_cases
     FROM app_users u
     JOIN user_roles ur
       ON ur.user_id = u.user_id
     JOIN roles r
       ON r.role_id = ur.role_id
      AND r.role_name = 'FRAUD_ANALYST'
     LEFT JOIN account_holders h
       ON h.user_id = u.user_id
     LEFT JOIN fraud_cases fc
       ON fc.assigned_analyst_id = u.user_id
     GROUP BY u.user_id, name, u.phone, u.email, u.status
     ORDER BY u.user_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    analystId: Number(row.analystId),
    name: row.name,
    phone: row.phone,
    email: row.email ?? null,
    status: row.status,
    openCases: Number(row.openCases ?? 0),
    closedCases: Number(row.closedCases ?? 0),
  }));
}
