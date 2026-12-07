import crypto from "node:crypto";

import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import {
  LIMIT_TYPES,
  ROLES,
  WALLET_STATUSES,
  WALLET_TYPES,
} from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { maskName } from "../../lib/format.js";
import {
  clampNonNegativeMoney,
  fromPaisa,
  subtractMoney,
  toPaisa,
} from "../../lib/money.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import {
  findActiveWalletLimits,
  findAgentFloatWalletByHolderId,
  findOutgoingLimitUsage,
  findPrimaryCustomerWalletByPhone as findPrimaryCustomerWalletByPhoneRepo,
  findWalletById,
  findWalletByNo as findWalletByNoRepo,
  findWalletLookupByNo,
  findWalletTypeIdByCode,
  findWalletsByHolderId,
  insertDefaultWalletLimits,
  insertWallet,
  listWalletStatement,
  updateWalletLabel,
} from "./wallets.repository.js";

function buildLimitSummary(activeLimits, usage) {
  // Limits are ordered newest effective_from first, so the first match per type wins.
  const latestByType = new Map();
  for (const row of activeLimits) {
    if (!latestByType.has(row.limitType)) {
      latestByType.set(row.limitType, row);
    }
  }

  const dailyUsed = fromPaisa(toPaisa(usage.dailyUsed));
  const monthlyUsed = fromPaisa(toPaisa(usage.monthlyUsed));

  const perTxnRule = latestByType.get(LIMIT_TYPES.PER_TXN);
  const dailyRule = latestByType.get(LIMIT_TYPES.DAILY);
  const monthlyRule = latestByType.get(LIMIT_TYPES.MONTHLY);

  return {
    perTxn: perTxnRule
      ? {
          max: perTxnRule.maxAmount,
          remaining: perTxnRule.maxAmount,
        }
      : null,
    daily: dailyRule
      ? {
          max: dailyRule.maxAmount,
          used: dailyUsed,
          remaining: clampNonNegativeMoney(
            subtractMoney(dailyRule.maxAmount, dailyUsed),
          ),
        }
      : null,
    monthly: monthlyRule
      ? {
          max: monthlyRule.maxAmount,
          used: monthlyUsed,
          remaining: clampNonNegativeMoney(
            subtractMoney(monthlyRule.maxAmount, monthlyUsed),
          ),
        }
      : null,
  };
}

/**
 * Load a wallet and verify it belongs to the authenticated holder.
 * Returns 404 (not 403) when owned by someone else so IDs cannot be probed.
 */
export async function getOwnedWallet(user, walletId, conn = db) {
  const wallet = await findWalletById(conn, walletId);
  const userHolderId = user?.holder?.id;

  if (!wallet || !userHolderId || Number(wallet.holderId) !== Number(userHolderId)) {
    throw new AppError("NOT_FOUND");
  }

  return wallet;
}

/**
 * Load a wallet and verify the caller can read it (owner, ADMIN, or AUDITOR).
 * Returns 404 when missing or inaccessible.
 */
export async function getReadableWallet(user, walletId, conn = db) {
  const wallet = await findWalletById(conn, walletId);

  if (!wallet) {
    throw new AppError("NOT_FOUND");
  }

  const isStaffReader =
    Array.isArray(user?.roles) &&
    (user.roles.includes(ROLES.ADMIN) || user.roles.includes(ROLES.AUDITOR));

  if (isStaffReader) {
    return wallet;
  }

  const userHolderId = user?.holder?.id;
  if (!userHolderId || Number(wallet.holderId) !== Number(userHolderId)) {
    throw new AppError("NOT_FOUND");
  }

  return wallet;
}

// Public service lookup by wallet number for sibling modules (e.g., admin float load).
export async function findWalletByNo(walletNo, conn = db) {
  return findWalletByNoRepo(conn, walletNo);
}

// Public service lookup for a customer's primary personal wallet by phone (used by agent).
export async function findPrimaryCustomerWalletByPhone(phone, conn = db) {
  return findPrimaryCustomerWalletByPhoneRepo(conn, phone);
}

// Public service lookup for an agent's float wallet by holder ID (used by agent).
export async function findAgentFloatWallet(holderId, conn = db) {
  return findAgentFloatWalletByHolderId(conn, holderId);
}

// List wallets owned by the currently authenticated customer.
export async function listMyWallets(user, conn = db) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    return [];
  }

  return findWalletsByHolderId(conn, holderId);
}

// Return wallet details, holder summary, and active limit usage/remaining amounts.
export async function getWalletDetail(user, walletId, conn = db) {
  const wallet = await getReadableWallet(user, walletId, conn);

  const [activeLimits, usage] = await Promise.all([
    findActiveWalletLimits(conn, walletId),
    findOutgoingLimitUsage(conn, walletId),
  ]);

  return {
    walletId: wallet.walletId,
    holderId: wallet.holderId,
    userId: wallet.userId,
    walletNo: wallet.walletNo,
    label: wallet.label,
    status: wallet.status,
    walletType: wallet.walletType,
    openedAt: wallet.openedAt,
    closedAt: wallet.closedAt,
    balance: wallet.balance,
    limits: buildLimitSummary(activeLimits, usage),
    holder: wallet.holder,
  };
}

// Return paginated ledger statement rows with full-history running balances.
export async function getWalletStatement(user, walletId, query, conn = db) {
  const wallet = await getReadableWallet(user, walletId, conn);

  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listWalletStatement(conn, wallet.walletNo, {
    from: query.from,
    to: query.to,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Look up a recipient wallet by number, returning only status and masked holder name.
export async function lookupWallet(walletNo, conn = db) {
  const wallet = await findWalletLookupByNo(conn, walletNo);

  if (!wallet) {
    throw new AppError("NOT_FOUND", {
      message: "Recipient wallet was not found.",
    });
  }

  return {
    walletId: wallet.walletId,
    walletNo: wallet.walletNo,
    status: wallet.status,
    walletType: wallet.walletType,
    maskedName: maskName(wallet.fullName),
  };
}

function formatWalletListItem(wallet) {
  return {
    walletId: wallet.walletId,
    holderId: wallet.holderId,
    walletNo: wallet.walletNo,
    label: wallet.label,
    status: wallet.status,
    walletType: wallet.walletType,
    openedAt: wallet.openedAt,
    balance: wallet.balance,
  };
}

function generateExtraWalletNo() {
  return `W${crypto.randomInt(10000000, 100000000)}`;
}

// Reusable inside-transaction helper to create a personal wallet and its default limits.
export async function openPersonalWallet(conn, { holderId, walletNo, label }) {
  const walletTypeId = await findWalletTypeIdByCode(conn, WALLET_TYPES.PERSONAL);

  if (!walletTypeId) {
    throw new Error("Required PERSONAL wallet type is missing.");
  }

  const walletId = await insertWallet(conn, {
    holderId,
    walletTypeId,
    walletNo,
    label,
  });

  await insertDefaultWalletLimits(conn, walletId);

  return walletId;
}

// Open an additional PERSONAL wallet (W + 8 digits) for the authenticated customer.
export async function openAdditionalWallet(user, { label }) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    throw new AppError("FORBIDDEN");
  }

  const walletId = await withTransaction(async (conn) => {
    const maxAttempts = 5;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const walletNo = generateExtraWalletNo();

      try {
        return await openPersonalWallet(conn, {
          holderId,
          walletNo,
          label,
        });
      } catch (error) {
        if (error.code === "ER_DUP_ENTRY" && attempt < maxAttempts) {
          continue;
        }
        throw error;
      }
    }

    throw new AppError("CONFLICT", {
      message: "Could not allocate a unique wallet number. Please try again.",
    });
  });

  const created = await findWalletById(db, walletId);
  return formatWalletListItem(created);
}

// Rename an owned wallet's label (CLOSED wallets cannot be modified).
export async function renameWallet(user, walletId, { label }) {
  const wallet = await getOwnedWallet(user, walletId);

  if (wallet.status === WALLET_STATUSES.CLOSED) {
    throw new AppError("SOURCE_WALLET_NOT_ACTIVE", {
      message: "Closed wallets cannot be renamed.",
    });
  }

  await updateWalletLabel(db, { walletId, label });

  const updated = await findWalletById(db, walletId);
  return formatWalletListItem(updated);
}
