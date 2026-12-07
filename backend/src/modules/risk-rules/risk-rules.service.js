import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import { AppError } from "../../lib/errors.js";

import { recordAudit } from "../audit/audit.service.js";
import {
  findRiskParamsByRuleId,
  findRiskRuleById,
  listAllRiskParams,
  listRiskRules as listRiskRulesRepo,
  replaceRiskRuleParams,
  updateRiskRuleRow,
} from "./risk-rules.repository.js";

// List all fraud risk rules along with their parameter maps (in 2 queries, no N+1).
export async function listRiskRules(conn = db) {
  const [rules, paramRows] = await Promise.all([
    listRiskRulesRepo(conn),
    listAllRiskParams(conn),
  ]);

  const paramsByRule = new Map();
  for (const row of paramRows) {
    if (!paramsByRule.has(row.ruleId)) {
      paramsByRule.set(row.ruleId, {});
    }
    paramsByRule.get(row.ruleId)[row.paramName] = row.paramValue;
  }

  return rules.map((rule) => ({
    ...rule,
    params: paramsByRule.get(rule.ruleId) ?? {},
  }));
}

// Toggle a rule's active flag and/or severity inside an audited transaction.
export async function updateRiskRule(user, ruleId, payload) {
  return withTransaction(async (conn) => {
    const existing = await findRiskRuleById(conn, ruleId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    const nextIsActive =
      payload.isActive !== undefined ? payload.isActive : existing.isActive;
    const nextSeverity =
      payload.severity !== undefined ? payload.severity : existing.severity;

    await updateRiskRuleRow(conn, ruleId, {
      isActive: nextIsActive,
      severity: nextSeverity,
    });

    const updated = await findRiskRuleById(conn, ruleId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_RISK_RULE",
      entityType: "RISK_RULE",
      entityId: ruleId,
      oldValues: {
        isActive: existing.isActive,
        severity: existing.severity,
      },
      newValues: {
        isActive: updated.isActive,
        severity: updated.severity,
      },
    });

    const params = await findRiskParamsByRuleId(conn, ruleId);

    return {
      ...updated,
      params,
    };
  });
}

// Read parameter key/value map for one risk rule.
export async function getRiskRuleParams(ruleId, conn = db) {
  const rule = await findRiskRuleById(conn, ruleId);

  if (!rule) {
    throw new AppError("NOT_FOUND");
  }

  return findRiskParamsByRuleId(conn, ruleId);
}

// Replace all parameters of a risk rule atomically and write an audit log.
export async function replaceRiskParams(user, ruleId, paramsMap) {
  return withTransaction(async (conn) => {
    const rule = await findRiskRuleById(conn, ruleId);

    if (!rule) {
      throw new AppError("NOT_FOUND");
    }

    const oldParams = await findRiskParamsByRuleId(conn, ruleId);

    await replaceRiskRuleParams(conn, ruleId, paramsMap);

    const newParams = await findRiskParamsByRuleId(conn, ruleId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "REPLACE_RISK_RULE_PARAMS",
      entityType: "RISK_RULE",
      entityId: ruleId,
      oldValues: oldParams,
      newValues: newParams,
    });

    return newParams;
  });
}
