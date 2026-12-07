import { db } from "../../config/db.js";
import { WALLET_STATUSES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";

import { findWalletByNo } from "../wallets/wallets.service.js";
import {
  deleteBeneficiary,
  findBeneficiaryByIdForHolder,
  insertBeneficiary,
  listBeneficiariesByHolderId,
  updateBeneficiaryNickname,
} from "./beneficiaries.repository.js";

// List beneficiaries owned by the authenticated customer.
export async function listBeneficiaries(user, conn = db) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    return [];
  }

  return listBeneficiariesByHolderId(conn, holderId);
}

// Save a recipient wallet (including self-wallets) as a named beneficiary.
export async function createBeneficiary(user, { nickname, walletNo }) {
  const ownerHolderId = user?.holder?.id;
  if (!ownerHolderId) {
    throw new AppError("FORBIDDEN");
  }

  const targetWallet = await findWalletByNo(walletNo);

  if (!targetWallet || targetWallet.status === WALLET_STATUSES.CLOSED) {
    throw new AppError("DESTINATION_NOT_FOUND", {
      message: "Recipient wallet was not found.",
    });
  }

  let beneficiaryId;

  try {
    beneficiaryId = await insertBeneficiary(db, {
      ownerHolderId,
      beneficiaryWalletId: targetWallet.walletId,
      nickname,
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("CONFLICT", {
        message: "This wallet is already saved in your beneficiaries.",
        cause: error,
      });
    }

    throw error;
  }

  const created = await findBeneficiaryByIdForHolder(
    db,
    beneficiaryId,
    ownerHolderId,
  );

  if (!created) {
    throw new AppError("INTERNAL");
  }

  return created;
}

// Rename a saved beneficiary owned by the caller; return 404 for missing or foreign IDs.
export async function updateBeneficiary(user, beneficiaryId, { nickname }) {
  const ownerHolderId = user?.holder?.id;
  if (!ownerHolderId) {
    throw new AppError("NOT_FOUND");
  }

  const existing = await findBeneficiaryByIdForHolder(
    db,
    beneficiaryId,
    ownerHolderId,
  );

  if (!existing) {
    throw new AppError("NOT_FOUND");
  }

  await updateBeneficiaryNickname(db, {
    beneficiaryId,
    ownerHolderId,
    nickname,
  });

  return findBeneficiaryByIdForHolder(db, beneficiaryId, ownerHolderId);
}

// Remove a saved beneficiary owned by the caller; return 404 for missing or foreign IDs.
export async function removeBeneficiary(user, beneficiaryId) {
  const ownerHolderId = user?.holder?.id;
  if (!ownerHolderId) {
    throw new AppError("NOT_FOUND");
  }

  const deletedRows = await deleteBeneficiary(db, {
    beneficiaryId,
    ownerHolderId,
  });

  if (deletedRows === 0) {
    throw new AppError("NOT_FOUND");
  }

  return { deleted: true };
}
