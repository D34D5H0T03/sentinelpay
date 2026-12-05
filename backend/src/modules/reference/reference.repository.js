import { mapRows } from "../../lib/case.js";

// Fetch all system roles sorted deterministically by ID.
export async function listRoles(executor) {
  const [rows] = await executor.execute(
    `SELECT role_id, role_name
     FROM roles
     ORDER BY role_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    roleId: Number(row.roleId),
    roleName: row.roleName,
  }));
}

// Fetch wallet types allowed in the system (PERSONAL, AGENT_FLOAT).
export async function listWalletTypes(executor) {
  const [rows] = await executor.execute(
    `SELECT wallet_type_id, code, name, allowed_holder_type
     FROM wallet_types
     ORDER BY wallet_type_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    walletTypeId: Number(row.walletTypeId),
    code: row.code,
    name: row.name,
    allowedHolderType: row.allowedHolderType,
  }));
}

// Fetch transaction types (SEND_MONEY, CASH_IN, CASH_OUT, FLOAT_LOAD, REVERSAL).
export async function listTransactionTypes(executor) {
  const [rows] = await executor.execute(
    `SELECT type_id, code, name
     FROM transaction_types
     ORDER BY type_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    typeId: Number(row.typeId),
    code: row.code,
    name: row.name,
  }));
}

// Fetch currently effective fee schedule rows paired with their transaction type code.
export async function listActiveFeeRules(executor) {
  const [rows] = await executor.execute(
    `SELECT
       fr.fee_rule_id,
       fr.type_id,
       tt.code AS type_code,
       fr.min_amount,
       fr.max_amount,
       fr.fee_flat,
       fr.fee_percent,
       DATE_FORMAT(fr.effective_from, '%Y-%m-%d') AS effective_from,
       DATE_FORMAT(fr.effective_to, '%Y-%m-%d') AS effective_to
     FROM fee_rules fr
     JOIN transaction_types tt
       ON tt.type_id = fr.type_id
     WHERE fr.effective_from <= CURDATE()
       AND (fr.effective_to IS NULL OR fr.effective_to >= CURDATE())
     ORDER BY tt.type_id ASC, fr.min_amount ASC, fr.effective_from DESC`,
  );

  return mapRows(rows).map((row) => ({
    feeRuleId: Number(row.feeRuleId),
    typeId: Number(row.typeId),
    typeCode: row.typeCode,
    minAmount: row.minAmount,
    maxAmount: row.maxAmount,
    feeFlat: row.feeFlat,
    feePercent: row.feePercent,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
  }));
}

// Fetch configured fraud detection rules.
export async function listRiskRules(executor) {
  const [rows] = await executor.execute(
    `SELECT rule_id, rule_code, description, severity, is_active
     FROM risk_rules
     ORDER BY rule_id ASC`,
  );

  return mapRows(rows).map((row) => ({
    ruleId: Number(row.ruleId),
    ruleCode: row.ruleCode,
    description: row.description,
    severity: row.severity,
    isActive: Boolean(row.isActive),
  }));
}
