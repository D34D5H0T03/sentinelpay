import { db } from "../../config/db.js";
import { ROLES, TXN_TYPES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { maskReversalReason } from "../../lib/format.js";
import { addMoney, isPositiveMoney, normalizeMoney } from "../../lib/money.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { postTransfer } from "../ledger/ledger.service.js";
import { getOwnedWallet } from "../wallets/wallets.service.js";
import {
  findTransactionById,
  findTransactionStatusHistory,
  isAnyWalletAlerted,
  listTransactionsForCustomer,
  quoteFee,
} from "./transactions.repository.js";

// Preview the fee and total debit for a transaction type and amount.
export async function quoteTransfer({ type, amount }, conn = db) {
  if (!isPositiveMoney(amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const normalizedAmount = normalizeMoney(amount);
  const fee = await quoteFee(conn, type, normalizedAmount);
  const total = addMoney(normalizedAmount, fee);

  return {
    type,
    amount: normalizedAmount,
    fee,
    total,
  };
}

// Execute a customer-initiated wallet-to-wallet transfer via wallets + ledger services.
export async function sendMoney(user, payload) {
  const sourceWallet = await getOwnedWallet(user, payload.fromWalletId);

  const { httpStatus, transaction } = await postTransfer({
    type: TXN_TYPES.SEND_MONEY,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: sourceWallet.walletNo,
    destRef: payload.toWalletNo,
    amount: payload.amount,
    note: payload.note ?? null,
  });

  return {
    httpStatus,
    transaction,
  };
}

// Move money without fees between two wallets owned by the same customer.
export async function transferBetweenOwnWallets(user, payload) {
  const sourceWallet = await getOwnedWallet(user, payload.fromWalletId);
  const destWallet = await getOwnedWallet(user, payload.toWalletId);

  const { httpStatus, transaction } = await postTransfer({
    type: TXN_TYPES.SELF_TRANSFER,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: sourceWallet.walletNo,
    destRef: destWallet.walletNo,
    amount: payload.amount,
    note: payload.note ?? null,
  });

  return {
    httpStatus,
    transaction,
  };
}

// List transactions belonging to the authenticated customer.
export async function listMyTransactions(user, query, conn = db) {
  const holderId = user?.holder?.id ?? 0;

  if (query.walletId) {
    await getOwnedWallet(user, query.walletId, conn);
  }

  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listTransactionsForCustomer(conn, {
    userId: user.id,
    holderId,
    walletId: query.walletId,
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

// Return a single transaction receipt with status history after verifying access.
export async function getTransactionReceipt(user, transactionId, conn = db) {
  const txn = await findTransactionById(conn, transactionId);

  if (!txn) {
    throw new AppError("NOT_FOUND");
  }

  const isPrivilegedReader =
    Array.isArray(user?.roles) &&
    (user.roles.includes(ROLES.ADMIN) || user.roles.includes(ROLES.AUDITOR));

  if (!isPrivilegedReader) {
    const holderId = user?.holder?.id;
    const isParty =
      txn.initiatedByUserId === user.id ||
      (holderId !== undefined &&
        holderId !== null &&
        (txn.sourceHolderId === holderId || txn.destHolderId === holderId));

    let analystAllowed = false;
    if (
      !isParty &&
      Array.isArray(user?.roles) &&
      user.roles.includes(ROLES.FRAUD_ANALYST)
    ) {
      const partyWalletIds = [txn.sourceWalletId, txn.destWalletId].filter(
        (id) => id !== null,
      );
      analystAllowed = await isAnyWalletAlerted(conn, partyWalletIds);
    }

    if (!isParty && !analystAllowed) {
      throw new AppError("NOT_FOUND");
    }
  }

  const history = await findTransactionStatusHistory(conn, transactionId);

  return {
    transactionId: txn.transactionId,
    referenceNo: txn.referenceNo,
    typeCode: txn.typeCode,
    status: txn.status,
    amount: txn.amount,
    feeAmount: txn.feeAmount,
    failureReason: txn.failureReason,
    reversalOfTransactionId: txn.reversalOfTransactionId,
    reversedByTransactionId: txn.reversedByTransactionId,
    sourceRef: txn.sourceRef,
    sourceHolder: txn.sourceHolder,
    destRef: txn.destRef,
    destHolder: txn.destHolder,
    note: maskReversalReason(
      txn.note,
      txn.typeCode === TXN_TYPES.REVERSAL,
      isPrivilegedReader,
    ),
    createdAt: txn.createdAt,
    completedAt: txn.completedAt,
    history,
    reversalTransaction: txn.reversalTransaction,
  };
}
