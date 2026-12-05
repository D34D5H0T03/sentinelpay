import { db } from "../../config/db.js";
import { ROLES, TXN_STATUSES, TXN_TYPES } from "../../lib/constants.js";
import { AppError, POST_TRANSFER_ERROR_CODES } from "../../lib/errors.js";
import { addMoney, isPositiveMoney, normalizeMoney } from "../../lib/money.js";
import { assertWalletOwnedBy, hasAnyRole } from "../../lib/ownership.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { findWalletById } from "../wallets/wallets.repository.js";
import {
  findTransactionById,
  findTransactionStatusHistory,
  isAnyWalletAlerted,
  listTransactionsForCustomer,
  postTransfer,
  quoteFee,
} from "./transactions.repository.js";

function formatSendReceipt(txn) {
  return {
    transactionId: txn.transactionId,
    referenceNo: txn.referenceNo,
    type: txn.typeCode,
    status: txn.status,
    amount: txn.amount,
    fee: txn.feeAmount,
    sourceRef: txn.sourceRef,
    destRef: txn.destRef,
    note: txn.note,
    createdAt: txn.createdAt,
    completedAt: txn.completedAt,
  };
}

/**
 * Translate sp_post_transfer OUT parameters into either a success descriptor
 * or a catalogue AppError without leaking raw MySQL messages.
 */
export function interpretPostTransferOutcome(outcome) {
  if (
    outcome?.result === TXN_STATUSES.COMPLETED &&
    outcome?.message === "OK"
  ) {
    return {
      isDuplicate: false,
      httpStatus: 201,
      txnId: outcome.txnId,
    };
  }

  if (outcome?.message === "DUPLICATE_REQUEST" && outcome?.txnId) {
    return {
      isDuplicate: true,
      httpStatus: 200,
      txnId: outcome.txnId,
      result: outcome.result,
    };
  }

  if (POST_TRANSFER_ERROR_CODES.has(outcome?.message)) {
    throw new AppError(outcome.message);
  }

  console.error("Unexpected sp_post_transfer failure:", outcome);
  throw new AppError("INTERNAL");
}

// Preview the fee and total debit for a transaction type and amount.
export async function quoteTransfer({ type, amount }) {
  if (!isPositiveMoney(amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const normalizedAmount = normalizeMoney(amount);
  const fee = await quoteFee(db, type, normalizedAmount);
  const total = addMoney(normalizedAmount, fee);

  return {
    type,
    amount: normalizedAmount,
    fee,
    total,
  };
}

// Execute a customer-initiated wallet-to-wallet transfer via sp_post_transfer.
export async function sendMoney(user, payload) {
  if (!isPositiveMoney(payload.amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const normalizedAmount = normalizeMoney(payload.amount);

  // sp_post_transfer trusts its caller, so ownership must be enforced here.
  const sourceWallet = await findWalletById(db, payload.fromWalletId);
  assertWalletOwnedBy(sourceWallet, user);

  const rawOutcome = await postTransfer({
    typeCode: TXN_TYPES.SEND_MONEY,
    userId: user.id,
    idempotencyKey: payload.idempotencyKey,
    sourceRef: sourceWallet.walletNo,
    destRef: payload.toWalletNo,
    amount: normalizedAmount,
    note: payload.note ?? null,
  });

  const interpreted = interpretPostTransferOutcome(rawOutcome);
  const transaction = await findTransactionById(db, interpreted.txnId);

  if (!transaction) {
    throw new AppError("INTERNAL");
  }

  // If the original idempotent attempt failed, return the same business error.
  if (
    interpreted.isDuplicate &&
    transaction.status === TXN_STATUSES.FAILED
  ) {
    if (POST_TRANSFER_ERROR_CODES.has(transaction.failureReason)) {
      throw new AppError(transaction.failureReason);
    }

    throw new AppError("INTERNAL");
  }

  return {
    httpStatus: interpreted.httpStatus,
    transaction: formatSendReceipt(transaction),
  };
}

// List transactions belonging to the authenticated customer.
export async function listMyTransactions(user, query) {
  const holderId = user?.holder?.id ?? 0;

  if (query.walletId) {
    const wallet = await findWalletById(db, query.walletId);
    assertWalletOwnedBy(wallet, user);
  }

  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listTransactionsForCustomer(db, {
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

  return buildPagination(items, page, pageSize, total);
}

// Return a single transaction receipt with status history after verifying access.
export async function getTransactionReceipt(user, transactionId) {
  const txn = await findTransactionById(db, transactionId);

  if (!txn) {
    throw new AppError("NOT_FOUND");
  }

  const isPrivilegedReader = hasAnyRole(user, [ROLES.ADMIN, ROLES.AUDITOR]);

  if (!isPrivilegedReader) {
    const holderId = user?.holder?.id;
    const isParty =
      txn.initiatedByUserId === user.id ||
      (holderId !== undefined &&
        holderId !== null &&
        (txn.sourceHolderId === holderId || txn.destHolderId === holderId));

    let analystAllowed = false;
    if (!isParty && hasAnyRole(user, [ROLES.FRAUD_ANALYST])) {
      const partyWalletIds = [txn.sourceWalletId, txn.destWalletId].filter(
        (id) => id !== null,
      );
      analystAllowed = await isAnyWalletAlerted(db, partyWalletIds);
    }

    if (!isParty && !analystAllowed) {
      throw new AppError("NOT_FOUND");
    }
  }

  const history = await findTransactionStatusHistory(db, transactionId);

  return {
    transactionId: txn.transactionId,
    referenceNo: txn.referenceNo,
    typeCode: txn.typeCode,
    status: txn.status,
    amount: txn.amount,
    feeAmount: txn.feeAmount,
    failureReason: txn.failureReason,
    sourceRef: txn.sourceRef,
    sourceHolder: txn.sourceHolder,
    destRef: txn.destRef,
    destHolder: txn.destHolder,
    note: txn.note,
    createdAt: txn.createdAt,
    completedAt: txn.completedAt,
    history,
    reversalTransaction: txn.reversalTransaction,
  };
}
