import { db } from "../../config/db.js";
import { LIMIT_TYPES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { maskName } from "../../lib/format.js";
import {
  clampNonNegativeMoney,
  fromPaisa,
  subtractMoney,
  toPaisa,
} from "../../lib/money.js";
import { assertWalletReadableBy } from "../../lib/ownership.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import {
  findActiveWalletLimits,
  findOutgoingLimitUsage,
  findWalletById,
  findWalletLookupByNo,
  findWalletsByHolderId,
  listWalletStatement,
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

// List wallets owned by the currently authenticated customer.
export async function listMyWallets(user) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    return [];
  }

  return findWalletsByHolderId(db, holderId);
}

// Return wallet details, holder summary, and active limit usage/remaining amounts.
export async function getWalletDetail(user, walletId) {
  const wallet = await findWalletById(db, walletId);
  assertWalletReadableBy(wallet, user);

  const [activeLimits, usage] = await Promise.all([
    findActiveWalletLimits(db, walletId),
    findOutgoingLimitUsage(db, walletId),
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
export async function getWalletStatement(user, walletId, query) {
  const wallet = await findWalletById(db, walletId);
  assertWalletReadableBy(wallet, user);

  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listWalletStatement(db, wallet.walletNo, {
    from: query.from,
    to: query.to,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Look up a recipient wallet by number, returning only status and masked holder name.
export async function lookupWallet(walletNo) {
  const wallet = await findWalletLookupByNo(db, walletNo);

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
