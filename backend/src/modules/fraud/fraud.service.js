import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import { ALERT_STATUSES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { recordAudit } from "../audit/audit.service.js";
import { getRiskRuleParams } from "../risk-rules/risk-rules.service.js";
import {
  callRunFraudRules,
  findAlertDetailById,
  listAlerts as listAlertsRepo,
  listWindowTransactionsForWallet,
  updateAlertStatusRow,
} from "./fraud.repository.js";

// Trigger sp_run_fraud_rules on a dedicated connection and audit the execution.
export async function runFraudDetection(user, { asOf = null } = {}) {
  const alertsCreated = await callRunFraudRules(asOf);

  await recordAudit(null, {
    actorUserId: user.id,
    action: "RUN_FRAUD_RULES",
    entityType: "SYSTEM",
    entityId: 0,
    oldValues: null,
    newValues: {
      alertsCreated,
      asOf: asOf ?? null,
    },
  });

  return {
    alertsCreated,
    asOf: asOf ?? null,
  };
}

// Paginated alerts queue for FRAUD_ANALYST and ADMIN.
export async function getFraudAlerts(query, conn = db) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listAlertsRepo(conn, {
    status: query.status,
    rule: query.rule,
    severity: query.severity,
    from: query.from,
    to: query.to,
    search: query.search,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Detailed alert context including rule parameters, wallet snapshot, and window transactions.
export async function getFraudAlertDetail(alertId, conn = db) {
  const alert = await findAlertDetailById(conn, alertId);

  if (!alert) {
    throw new AppError("NOT_FOUND");
  }

  const [ruleParams, windowTransactions] = await Promise.all([
    getRiskRuleParams(alert.ruleId, conn),
    listWindowTransactionsForWallet(conn, {
      walletId: alert.walletId,
      windowStart: alert.windowStart,
      windowEnd: alert.windowEnd,
    }),
  ]);

  return {
    ...alert,
    ruleParams,
    windowTransactions,
  };
}

// Analyst-only direct resolution for an OPEN alert (blocked while attached to a case).
export async function updateFraudAlertStatus(user, alertId, payload) {
  return withTransaction(async (conn) => {
    const existing = await findAlertDetailById(conn, alertId, {
      forUpdate: true,
    });

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    if (
      existing.status === ALERT_STATUSES.IN_CASE ||
      existing.caseId !== null
    ) {
      throw new AppError("CONFLICT", {
        message:
          "This alert is assigned to a case and must be resolved through the case.",
      });
    }

    if (existing.status !== ALERT_STATUSES.OPEN) {
      throw new AppError("CONFLICT", {
        message: "Only OPEN alerts can be dismissed or confirmed.",
      });
    }

    await updateAlertStatusRow(conn, alertId, payload.status);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_ALERT_STATUS",
      entityType: "RISK_ALERT",
      entityId: alertId,
      oldValues: { status: existing.status },
      newValues: {
        status: payload.status,
        ...(payload.reason ? { reason: payload.reason } : {}),
      },
    });

    return findAlertDetailById(conn, alertId);
  });
}
