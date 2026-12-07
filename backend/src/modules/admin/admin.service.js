import { withTransaction } from "../../db/withTransaction.js";
import { TXN_TYPES, WALLET_TYPES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { isPositiveMoney } from "../../lib/money.js";

import { recordAudit } from "../audit/audit.service.js";
import { postTransfer } from "../ledger/ledger.service.js";
import {
  addWalletLimit as addWalletLimitInWallets,
  deleteFutureWalletLimit as deleteFutureWalletLimitInWallets,
  endWalletLimit as endWalletLimitInWallets,
  findWalletByNo,
  listAllWallets,
  listWalletLimitsForAdmin,
  setWalletStatus as setWalletStatusInWallets,
} from "../wallets/wallets.service.js";

// Load e-money float from SETTLEMENT into an agent's AGENT_FLOAT wallet and record an audit log.
export async function loadFloat(user, payload) {
  if (!isPositiveMoney(payload.amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const wallet = await findWalletByNo(payload.agentWalletNo);

  // sp_post_transfer does not enforce wallet type; prevent loading SETTLEMENT into PERSONAL wallets.
  if (!wallet || wallet.walletType !== WALLET_TYPES.AGENT_FLOAT) {
    throw new AppError("DESTINATION_NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  const { httpStatus, isDuplicate, transaction } = await postTransfer({
    type: TXN_TYPES.FLOAT_LOAD,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: "SETTLEMENT",
    destRef: wallet.walletNo,
    amount: payload.amount,
    note: `Float load to ${wallet.walletNo}`,
  });

  // sp_post_transfer owns its own transaction, so audit only newly completed loads.
  if (!isDuplicate) {
    await recordAudit(null, {
      actorUserId: user.id,
      action: "FLOAT_LOAD",
      entityType: "WALLET",
      entityId: wallet.walletId,
      oldValues: null,
      newValues: {
        transactionId: transaction.transactionId,
        referenceNo: transaction.referenceNo,
        agentWalletNo: wallet.walletNo,
        amount: transaction.amount,
      },
    });
  }

  return {
    httpStatus,
    transaction,
  };
}

// List and search all wallets across holders.
export async function getAdminWallets(query) {
  return listAllWallets(query);
}

// Freeze, unfreeze, or close a wallet atomically with an audit entry.
export async function updateAdminWalletStatus(user, walletId, { status }) {
  return withTransaction(async (conn) => {
    const result = await setWalletStatusInWallets(walletId, status, conn);

    if (result.oldStatus !== result.newStatus) {
      await recordAudit(conn, {
        actorUserId: user.id,
        action: "UPDATE_WALLET_STATUS",
        entityType: "WALLET",
        entityId: walletId,
        oldValues: { status: result.oldStatus },
        newValues: { status: result.newStatus },
      });
    }

    return result.wallet;
  });
}

// List all limits configured for one wallet.
export async function getAdminWalletLimits(walletId) {
  return listWalletLimitsForAdmin(walletId);
}

// Add a new wallet limit (rejecting overlapping date ranges) and record an audit entry.
export async function createAdminWalletLimit(user, walletId, payload) {
  return withTransaction(async (conn) => {
    const created = await addWalletLimitInWallets(walletId, payload, conn);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "ADD_WALLET_LIMIT",
      entityType: "WALLET_LIMIT",
      entityId: walletId,
      oldValues: null,
      newValues: created,
    });

    return created;
  });
}

// End (or update effectiveTo on) an existing wallet limit and record an audit entry.
export async function endAdminWalletLimit(user, walletId, payload) {
  return withTransaction(async (conn) => {
    const { previous, updated } = await endWalletLimitInWallets(
      walletId,
      payload,
      conn,
    );

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "END_WALLET_LIMIT",
      entityType: "WALLET_LIMIT",
      entityId: walletId,
      oldValues: previous,
      newValues: updated,
    });

    return updated;
  });
}

// Delete a future wallet limit that has not started yet and record an audit entry.
export async function removeFutureAdminWalletLimit(
  user,
  { id: walletId, type: limitType, from: effectiveFrom },
) {
  return withTransaction(async (conn) => {
    const deleted = await deleteFutureWalletLimitInWallets(
      walletId,
      { limitType, effectiveFrom },
      conn,
    );

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "DELETE_WALLET_LIMIT",
      entityType: "WALLET_LIMIT",
      entityId: walletId,
      oldValues: deleted,
      newValues: null,
    });

    return { deleted: true };
  });
}
