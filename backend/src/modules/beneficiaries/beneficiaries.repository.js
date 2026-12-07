import { mapRow, mapRows } from "../../lib/case.js";

const BENEFICIARY_SELECT = `
  SELECT
    b.beneficiary_id,
    b.owner_holder_id,
    b.beneficiary_wallet_id,
    b.nickname,
    b.created_at,
    w.wallet_no,
    w.status AS wallet_status,
    wt.code AS wallet_type,
    h.full_name AS holder_name
  FROM beneficiaries b
  JOIN wallets w
    ON w.wallet_id = b.beneficiary_wallet_id
  JOIN wallet_types wt
    ON wt.wallet_type_id = w.wallet_type_id
  JOIN account_holders h
    ON h.holder_id = w.holder_id
`;

function mapBeneficiaryRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    beneficiaryId: Number(row.beneficiaryId),
    ownerHolderId: Number(row.ownerHolderId),
    walletId: Number(row.beneficiaryWalletId),
    walletNo: row.walletNo,
    walletStatus: row.walletStatus,
    walletType: row.walletType,
    nickname: row.nickname,
    holderName: row.holderName,
    createdAt: row.createdAt,
  };
}

// List all beneficiaries saved by one account holder, newest first.
export async function listBeneficiariesByHolderId(executor, ownerHolderId) {
  const [rows] = await executor.execute(
    `${BENEFICIARY_SELECT}
     WHERE b.owner_holder_id = ?
     ORDER BY b.created_at DESC, b.beneficiary_id DESC`,
    [ownerHolderId],
  );

  return rows.map(mapBeneficiaryRow);
}

// Fetch one beneficiary scoped to the owning holder.
export async function findBeneficiaryByIdForHolder(
  executor,
  beneficiaryId,
  ownerHolderId,
) {
  const [rows] = await executor.execute(
    `${BENEFICIARY_SELECT}
     WHERE b.beneficiary_id = ?
       AND b.owner_holder_id = ?
     LIMIT 1`,
    [beneficiaryId, ownerHolderId],
  );

  return rows.length === 0 ? null : mapBeneficiaryRow(rows[0]);
}

// Create a beneficiary entry for an owner and target wallet.
export async function insertBeneficiary(
  executor,
  { ownerHolderId, beneficiaryWalletId, nickname },
) {
  const [result] = await executor.execute(
    `INSERT INTO beneficiaries (owner_holder_id, beneficiary_wallet_id, nickname)
     VALUES (?, ?, ?)`,
    [ownerHolderId, beneficiaryWalletId, nickname],
  );

  return Number(result.insertId);
}

// Rename a saved beneficiary owned by the caller's holder.
export async function updateBeneficiaryNickname(
  executor,
  { beneficiaryId, ownerHolderId, nickname },
) {
  const [result] = await executor.execute(
    `UPDATE beneficiaries
     SET nickname = ?
     WHERE beneficiary_id = ?
       AND owner_holder_id = ?`,
    [nickname, beneficiaryId, ownerHolderId],
  );

  return result.affectedRows;
}

// Delete a saved beneficiary owned by the caller's holder.
export async function deleteBeneficiary(
  executor,
  { beneficiaryId, ownerHolderId },
) {
  const [result] = await executor.execute(
    `DELETE FROM beneficiaries
     WHERE beneficiary_id = ?
       AND owner_holder_id = ?`,
    [beneficiaryId, ownerHolderId],
  );

  return result.affectedRows;
}
