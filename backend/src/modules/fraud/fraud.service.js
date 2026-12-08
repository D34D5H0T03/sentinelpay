import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import {
  ALERT_STATUSES,
  CASE_EVENT_TYPES,
  CASE_OUTCOMES,
  CASE_STATUSES,
} from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { recordAudit } from "../audit/audit.service.js";
import { getRiskRuleParams } from "../risk-rules/risk-rules.service.js";
import {
  callRunFraudRules,
  closeCaseRow,
  findActiveFraudAnalystById,
  findAlertDetailById,
  findAlertsByRule,
  findAlertsPerDay,
  findAnalystCaseWorkload,
  findCaseById,
  findFalsePositiveStatsByRule,
  insertCaseEvent,
  insertFraudCase,
  linkAlertsToCase,
  listAlerts as listAlertsRepo,
  listAlertsForCase,
  listCases as listCasesRepo,
  listEventsForCase,
  listWindowTransactionsForWallet,
  lockAlertsByIds,
  resolveAlertsForClosedCase,
  updateAlertStatusRow,
  updateCaseAssignmentAndStatus,
} from "./fraud.repository.js";

function getDhakaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function buildRecentDhakaDates(days = 14) {
  const to = getDhakaToday();
  const anchor = new Date(`${to}T00:00:00.000Z`);
  anchor.setUTCDate(anchor.getUTCDate() - (days - 1));
  const from = anchor.toISOString().slice(0, 10);

  const dates = [];
  const cursor = new Date(`${from}T00:00:00.000Z`);
  for (let i = 0; i < days; i += 1) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { from, to, dates };
}

async function buildCaseDetail(executor, caseId) {
  const header = await findCaseById(executor, caseId);

  if (!header) {
    return null;
  }

  const [alerts, events] = await Promise.all([
    listAlertsForCase(executor, caseId),
    listEventsForCase(executor, caseId),
  ]);

  return {
    ...header,
    alertIds: alerts.map((a) => a.alertId),
    alertCount: alerts.length,
    alerts,
    events,
  };
}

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

// Paginated investigation cases list.
export async function getFraudCases(query, conn = db) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listCasesRepo(conn, {
    status: query.status,
    outcome: query.outcome,
    assignedAnalystId: query.assignedAnalystId,
    search: query.search,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Open a new investigation case from one or more OPEN alerts atomically.
export async function createFraudCase(user, { alertIds, note }) {
  return withTransaction(async (conn) => {
    const lockedAlerts = await lockAlertsByIds(conn, alertIds);

    if (lockedAlerts.length !== alertIds.length) {
      throw new AppError("NOT_FOUND", {
        message: "One or more selected alerts were not found.",
      });
    }

    const unavailable = lockedAlerts.filter(
      (a) => a.status !== ALERT_STATUSES.OPEN || a.caseId !== null,
    );

    if (unavailable.length > 0) {
      throw new AppError("CONFLICT", {
        message: "Only unassigned OPEN alerts can be added to a new case.",
      });
    }

    const dhakaYear = getDhakaToday().slice(0, 4);
    const { caseId, caseNo } = await insertFraudCase(conn, {
      dhakaYear,
      assignedAnalystId: null,
    });

    await linkAlertsToCase(conn, caseId, alertIds);

    await insertCaseEvent(conn, {
      caseId,
      actorUserId: user.id,
      eventType: CASE_EVENT_TYPES.NOTE,
      body: note ?? `Case opened with ${alertIds.length} alert(s).`,
    });

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "CREATE_FRAUD_CASE",
      entityType: "FRAUD_CASE",
      entityId: caseId,
      oldValues: null,
      newValues: { caseNo, alertIds },
    });

    return buildCaseDetail(conn, caseId);
  });
}

// Detailed fraud investigation case including linked alerts and chronological timeline.
export async function getFraudCaseDetail(caseId, conn = db) {
  const detail = await buildCaseDetail(conn, caseId);

  if (!detail) {
    throw new AppError("NOT_FOUND");
  }

  return detail;
}

// Assign an active FRAUD_ANALYST and/or change an open case's status.
export async function updateFraudCase(user, caseId, payload) {
  return withTransaction(async (conn) => {
    const existing = await findCaseById(conn, caseId, { forUpdate: true });

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    if (existing.status === CASE_STATUSES.CLOSED) {
      throw new AppError("CASE_ALREADY_CLOSED");
    }

    let nextAssigneeId = existing.assignedAnalystId;
    let assigneeRecord = null;

    if (payload.assignedAnalystId !== undefined) {
      if (payload.assignedAnalystId === null) {
        nextAssigneeId = null;
      } else {
        assigneeRecord = await findActiveFraudAnalystById(
          conn,
          payload.assignedAnalystId,
        );
        if (!assigneeRecord) {
          throw new AppError("VALIDATION_ERROR", {
            message: "Assigned user must be an active FRAUD_ANALYST.",
            details: [
              {
                field: "assignedAnalystId",
                message: "Assigned user must be an active FRAUD_ANALYST.",
              },
            ],
          });
        }
        nextAssigneeId = assigneeRecord.userId;
      }
    }

    const nextStatus = payload.status ?? existing.status;

    await updateCaseAssignmentAndStatus(conn, caseId, {
      assignedAnalystId: nextAssigneeId,
      status: nextStatus,
    });

    if (
      payload.assignedAnalystId !== undefined &&
      nextAssigneeId !== existing.assignedAnalystId
    ) {
      const assignText = assigneeRecord
        ? `Assigned to ${assigneeRecord.name} (${assigneeRecord.phone}).`
        : "Unassigned analyst.";

      await insertCaseEvent(conn, {
        caseId,
        actorUserId: user.id,
        eventType: CASE_EVENT_TYPES.ASSIGNED,
        body: assignText,
      });
    }

    if (payload.status !== undefined && nextStatus !== existing.status) {
      await insertCaseEvent(conn, {
        caseId,
        actorUserId: user.id,
        eventType: CASE_EVENT_TYPES.STATUS_CHANGE,
        body: `Status changed from ${existing.status} to ${nextStatus}.`,
      });
    }

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_FRAUD_CASE",
      entityType: "FRAUD_CASE",
      entityId: caseId,
      oldValues: {
        assignedAnalystId: existing.assignedAnalystId,
        status: existing.status,
      },
      newValues: {
        assignedAnalystId: nextAssigneeId,
        status: nextStatus,
      },
    });

    return buildCaseDetail(conn, caseId);
  });
}

// Append a chronological investigation note to an active (non-closed) fraud case.
export async function addFraudCaseEvent(user, caseId, { body }) {
  return withTransaction(async (conn) => {
    const existing = await findCaseById(conn, caseId, { forUpdate: true });

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    if (existing.status === CASE_STATUSES.CLOSED) {
      throw new AppError("CASE_ALREADY_CLOSED");
    }

    const eventId = await insertCaseEvent(conn, {
      caseId,
      actorUserId: user.id,
      eventType: CASE_EVENT_TYPES.NOTE,
      body,
    });

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "ADD_CASE_EVENT",
      entityType: "FRAUD_CASE",
      entityId: caseId,
      oldValues: null,
      newValues: { eventId, eventType: CASE_EVENT_TYPES.NOTE },
    });

    const events = await listEventsForCase(conn, caseId);
    return events.find((e) => e.eventId === eventId);
  });
}

// Close a fraud case with a mandatory outcome and propagate alert resolutions atomically.
export async function closeFraudCase(user, caseId, { outcome, note }) {
  return withTransaction(async (conn) => {
    const existing = await findCaseById(conn, caseId, { forUpdate: true });

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    if (existing.status === CASE_STATUSES.CLOSED) {
      throw new AppError("CASE_ALREADY_CLOSED");
    }

    const resolvedAlertStatus =
      outcome === CASE_OUTCOMES.CONFIRMED_FRAUD
        ? ALERT_STATUSES.CONFIRMED
        : ALERT_STATUSES.DISMISSED;

    await closeCaseRow(conn, caseId, outcome);
    await resolveAlertsForClosedCase(conn, caseId, resolvedAlertStatus);

    await insertCaseEvent(conn, {
      caseId,
      actorUserId: user.id,
      eventType: CASE_EVENT_TYPES.CLOSED,
      body: note ?? `Case closed with outcome ${outcome}.`,
    });

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "CLOSE_FRAUD_CASE",
      entityType: "FRAUD_CASE",
      entityId: caseId,
      oldValues: { status: existing.status, outcome: null },
      newValues: {
        status: CASE_STATUSES.CLOSED,
        outcome,
        resolvedAlertStatus,
        ...(note ? { note } : {}),
      },
    });

    return buildCaseDetail(conn, caseId);
  });
}

// Reusable inside-transaction helper to open an investigation case from a customer support check.
export async function openSupportFraudCase(
  conn,
  { actorUserId, assignedAnalystId = null, note },
) {
  const dhakaYear = getDhakaToday().slice(0, 4);
  const { caseId, caseNo } = await insertFraudCase(conn, {
    dhakaYear,
    assignedAnalystId,
  });

  await insertCaseEvent(conn, {
    caseId,
    actorUserId,
    eventType: CASE_EVENT_TYPES.NOTE,
    body: note,
  });

  await recordAudit(conn, {
    actorUserId,
    action: "CREATE_FRAUD_CASE",
    entityType: "FRAUD_CASE",
    entityId: caseId,
    oldValues: null,
    newValues: { caseNo, source: "SUPPORT_REQUEST" },
  });

  return { caseId, caseNo };
}

// Analytics summary: alerts by rule, 14-day daily alert counts, FP rates, and analyst workload.
export async function getFraudStats(conn = db) {
  const { from, to, dates } = buildRecentDhakaDates(14);

  const [alertsByRule, perDayRows, falsePositiveRate, analystWorkload] =
    await Promise.all([
      findAlertsByRule(conn),
      findAlertsPerDay(conn, { from, to }),
      findFalsePositiveStatsByRule(conn),
      findAnalystCaseWorkload(conn),
    ]);

  const countsByDate = new Map(perDayRows.map((row) => [row.date, row.alerts]));
  const alertsPerDay = dates.map((date) => ({
    date,
    alerts: countsByDate.get(date) ?? 0,
  }));

  return {
    alertsByRule,
    alertsPerDay,
    falsePositiveRate,
    analystWorkload,
  };
}
