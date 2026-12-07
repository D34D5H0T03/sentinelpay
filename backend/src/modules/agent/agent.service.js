import { db } from "../../config/db.js";
import { TXN_TYPES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { maskName, maskReversalReason } from "../../lib/format.js";
import { isPositiveMoney } from "../../lib/money.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { postTransfer } from "../ledger/ledger.service.js";
import {
  findAgentFloatWallet,
  findPrimaryCustomerWalletByPhone,
} from "../wallets/wallets.service.js";
import {
  findAgentTodayStats,
  listAgentTransactions,
} from "./agent.repository.js";

async function requireAgentFloatWallet(user, conn = db) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    return null;
  }

  return findAgentFloatWallet(holderId, conn);
}

// Agent dashboard: float balance, today's totals, and 5 most recent transactions.
export async function getAgentDashboard(user, conn = db) {
  const floatWallet = await requireAgentFloatWallet(user, conn);

  if (!floatWallet) {
    throw new AppError("NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  const [stats, recent] = await Promise.all([
    findAgentTodayStats(conn, floatWallet.walletId),
    listAgentTransactions(conn, {
      floatWalletId: floatWallet.walletId,
      pageSize: 5,
      offset: 0,
    }),
  ]);

  return {
    floatWallet: {
      walletId: floatWallet.walletId,
      walletNo: floatWallet.walletNo,
      label: floatWallet.label,
      status: floatWallet.status,
      walletType: floatWallet.walletType,
      openedAt: floatWallet.openedAt,
    },
    floatBalance: floatWallet.balance,
    todayCashIn: stats.todayCashIn,
    todayCashOut: stats.todayCashOut,
    todayTxnCount: stats.todayTxnCount,
    recentTransactions: recent.items,
  };
}

// Look up a customer by phone for cash-in/out confirmation (masked name and wallet status only).
export async function lookupCustomer(phone, conn = db) {
  const customer = await findPrimaryCustomerWalletByPhone(phone, conn);

  if (!customer) {
    throw new AppError("NOT_FOUND", {
      message: "Customer account was not found.",
    });
  }

  return {
    phone: customer.phone,
    maskedName: maskName(customer.fullName),
    kycStatus: customer.kycStatus,
    walletNo: customer.walletNo,
    walletStatus: customer.walletStatus,
  };
}

// Agent deposits physical cash and transfers e-money from agent float to customer's primary wallet.
export async function cashIn(user, payload) {
  if (!isPositiveMoney(payload.amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const [floatWallet, customer] = await Promise.all([
    requireAgentFloatWallet(user),
    findPrimaryCustomerWalletByPhone(payload.phone),
  ]);

  if (!floatWallet) {
    throw new AppError("SOURCE_NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  if (!customer) {
    throw new AppError("DESTINATION_NOT_FOUND", {
      message: "Customer wallet was not found for this phone number.",
    });
  }

  const { httpStatus, transaction } = await postTransfer({
    type: TXN_TYPES.CASH_IN,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: floatWallet.walletNo,
    destRef: customer.walletNo,
    amount: payload.amount,
    note: `Cash in via ${floatWallet.walletNo}`,
  });

  return {
    httpStatus,
    transaction,
  };
}

// Agent pays out physical cash and transfers e-money (plus 1.85% fee) from customer's primary wallet.
export async function cashOut(user, payload) {
  if (!isPositiveMoney(payload.amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const [customer, floatWallet] = await Promise.all([
    findPrimaryCustomerWalletByPhone(payload.phone),
    requireAgentFloatWallet(user),
  ]);

  if (!customer) {
    throw new AppError("SOURCE_NOT_FOUND", {
      message: "Customer wallet was not found for this phone number.",
    });
  }

  if (!floatWallet) {
    throw new AppError("DESTINATION_NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  const { httpStatus, transaction } = await postTransfer({
    type: TXN_TYPES.CASH_OUT,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: customer.walletNo,
    destRef: floatWallet.walletNo,
    amount: payload.amount,
    note: `Cash out via ${floatWallet.walletNo}`,
  });

  return {
    httpStatus,
    transaction,
  };
}

// Paginated history of transactions involving the agent's float wallet.
export async function listAgentHistory(user, query, conn = db) {
  const floatWallet = await requireAgentFloatWallet(user, conn);

  if (!floatWallet) {
    throw new AppError("NOT_FOUND", {
      message: "Agent float wallet was not found.",
    });
  }

  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listAgentTransactions(conn, {
    floatWalletId: floatWallet.walletId,
    type: query.type,
    status: query.status,
    from: query.from,
    to: query.to,
    search: query.search,
    pageSize,
    offset,
  });

  const maskedItems = items.map((item) => ({
    ...item,
    note: maskReversalReason(item.note, item.typeCode === TXN_TYPES.REVERSAL),
  }));

  return buildPagination(maskedItems, page, pageSize, total);
}
