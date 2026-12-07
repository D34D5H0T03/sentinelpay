import { mapRow, mapRows } from "../../lib/case.js";

function mapRiskRuleRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    ruleId: Number(row.ruleId),
    ruleCode: row.ruleCode,
    description: row.description,
    severity: row.severity,
    isActive: Boolean(row.isActive),
  };
}

export async function listRiskRules(executor) {
  const [rows] = await executor.execute(
    `SELECT rule_id, rule_code, description, severity, is_active
     FROM risk_rules
     ORDER BY rule_id ASC`,
  );

  return rows.map(mapRiskRuleRow);
}

export async function listAllRiskParams(executor) {
  const [rows] = await executor.execute(
    `SELECT rule_id, param_name, param_value
     FROM risk_rule_params
     ORDER BY rule_id ASC, param_name ASC`,
  );

  return mapRows(rows).map((row) => ({
    ruleId: Number(row.ruleId),
    paramName: row.paramName,
    paramValue: row.paramValue,
  }));
}

export async function findRiskRuleById(executor, ruleId) {
  const [rows] = await executor.execute(
    `SELECT rule_id, rule_code, description, severity, is_active
     FROM risk_rules
     WHERE rule_id = ?
     LIMIT 1`,
    [ruleId],
  );

  return rows.length === 0 ? null : mapRiskRuleRow(rows[0]);
}

export async function findRiskParamsByRuleId(executor, ruleId) {
  const [rows] = await executor.execute(
    `SELECT param_name, param_value
     FROM risk_rule_params
     WHERE rule_id = ?
     ORDER BY param_name ASC`,
    [ruleId],
  );

  const params = {};
  for (const row of mapRows(rows)) {
    params[row.paramName] = row.paramValue;
  }

  return params;
}

export async function updateRiskRuleRow(
  executor,
  ruleId,
  { isActive, severity },
) {
  await executor.execute(
    `UPDATE risk_rules
     SET is_active = ?,
         severity = ?
     WHERE rule_id = ?`,
    [isActive ? 1 : 0, severity, ruleId],
  );
}

export async function replaceRiskRuleParams(executor, ruleId, paramsMap) {
  await executor.execute(
    `DELETE FROM risk_rule_params
     WHERE rule_id = ?`,
    [ruleId],
  );

  const entries = Object.entries(paramsMap);
  if (entries.length === 0) {
    return;
  }

  const placeholders = entries.map(() => "(?, ?, ?)").join(", ");
  const values = [];

  for (const [paramName, paramValue] of entries) {
    values.push(ruleId, paramName, paramValue);
  }

  await executor.execute(
    `INSERT INTO risk_rule_params (rule_id, param_name, param_value)
     VALUES ${placeholders}`,
    values,
  );
}
