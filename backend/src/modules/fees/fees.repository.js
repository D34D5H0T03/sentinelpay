import { mapRow, mapRows } from "../../lib/case.js";

const FEE_RULE_SELECT = `
  SELECT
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
`;

function mapFeeRuleRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    feeRuleId: Number(row.feeRuleId),
    typeId: Number(row.typeId),
    typeCode: row.typeCode,
    minAmount: row.minAmount,
    maxAmount: row.maxAmount,
    feeFlat: row.feeFlat,
    feePercent: row.feePercent,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
  };
}

export async function listFeeRules(executor) {
  const [rows] = await executor.execute(
    `${FEE_RULE_SELECT}
     ORDER BY tt.type_id ASC, fr.effective_from DESC, fr.min_amount ASC, fr.fee_rule_id ASC`,
  );

  return rows.map(mapFeeRuleRow);
}

export async function findFeeRuleById(executor, feeRuleId) {
  const [rows] = await executor.execute(
    `${FEE_RULE_SELECT}
     WHERE fr.fee_rule_id = ?
     LIMIT 1`,
    [feeRuleId],
  );

  return rows.length === 0 ? null : mapFeeRuleRow(rows[0]);
}

export async function findTransactionTypeIdByCode(executor, typeCode) {
  const [rows] = await executor.execute(
    `SELECT type_id
     FROM transaction_types
     WHERE code = ?
     LIMIT 1`,
    [typeCode],
  );

  return rows.length > 0 ? Number(rows[0].type_id) : null;
}

// Lock existing rules for this transaction type inside a transaction and check for 2D overlap
// (overlapping amount bracket AND overlapping effective date window).
export async function findOverlappingFeeRule(
  executor,
  {
    typeId,
    minAmount,
    maxAmount,
    effectiveFrom,
    effectiveTo,
    excludeId = null,
  },
) {
  const [rows] = await executor.execute(
    `SELECT fee_rule_id
     FROM fee_rules
     WHERE type_id = ?
       AND (? IS NULL OR fee_rule_id <> ?)
       AND min_amount <= ?
       AND max_amount >= ?
       AND (effective_to IS NULL OR effective_to >= ?)
       AND (? IS NULL OR effective_from <= ?)
     LIMIT 1
     FOR UPDATE`,
    [
      typeId,
      excludeId,
      excludeId,
      maxAmount,
      minAmount,
      effectiveFrom,
      effectiveTo,
      effectiveTo,
    ],
  );

  return rows.length > 0 ? Number(rows[0].fee_rule_id) : null;
}

export async function insertFeeRule(
  executor,
  {
    typeId,
    minAmount,
    maxAmount,
    feeFlat,
    feePercent,
    effectiveFrom,
    effectiveTo,
  },
) {
  const [result] = await executor.execute(
    `INSERT INTO fee_rules
       (type_id, min_amount, max_amount, fee_flat, fee_percent, effective_from, effective_to)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      typeId,
      minAmount,
      maxAmount,
      feeFlat,
      feePercent,
      effectiveFrom,
      effectiveTo,
    ],
  );

  return Number(result.insertId);
}

export async function updateFeeRuleRow(
  executor,
  feeRuleId,
  {
    typeId,
    minAmount,
    maxAmount,
    feeFlat,
    feePercent,
    effectiveFrom,
    effectiveTo,
  },
) {
  await executor.execute(
    `UPDATE fee_rules
     SET type_id = ?,
         min_amount = ?,
         max_amount = ?,
         fee_flat = ?,
         fee_percent = ?,
         effective_from = ?,
         effective_to = ?
     WHERE fee_rule_id = ?`,
    [
      typeId,
      minAmount,
      maxAmount,
      feeFlat,
      feePercent,
      effectiveFrom,
      effectiveTo,
      feeRuleId,
    ],
  );
}

export async function deleteFeeRuleRow(executor, feeRuleId) {
  const [result] = await executor.execute(
    `DELETE FROM fee_rules
     WHERE fee_rule_id = ?`,
    [feeRuleId],
  );

  return result.affectedRows;
}
