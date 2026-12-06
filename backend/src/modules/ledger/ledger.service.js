import { db } from "../../config/db.js";
import { TXN_STATUSES } from "../../lib/constants.js";
import { AppError, POST_TRANSFER_ERROR_CODES } from "../../lib/errors.js";
import { isPositiveMoney, normalizeMoney } from "../../lib/money.js";

import {
  callPostTransfer,
  findPostingReceiptByTxnId,
} from "./ledger.repository.js";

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

/**
 * The single application entry point for posting money movements through
 * sp_post_transfer. Used by transactions, agent, and admin modules.
 */
export async function postTransfer({
  type,
  userId,
  idempotencyKey,
  sourceRef,
  destRef,
  amount,
  note = null,
}) {
  if (!isPositiveMoney(amount)) {
    throw new AppError("INVALID_AMOUNT");
  }

  const normalizedAmount = normalizeMoney(amount);

  const rawOutcome = await callPostTransfer({
    type,
    userId,
    idempotencyKey,
    sourceRef,
    destRef,
    amount: normalizedAmount,
    note,
  });

  const interpreted = interpretPostTransferOutcome(rawOutcome);
  const receipt = await findPostingReceiptByTxnId(db, interpreted.txnId);

  if (!receipt) {
    throw new AppError("INTERNAL");
  }

  // If the original idempotent attempt failed, return the same business error.
  if (interpreted.isDuplicate && receipt.status === TXN_STATUSES.FAILED) {
    if (POST_TRANSFER_ERROR_CODES.has(receipt.failureReason)) {
      throw new AppError(receipt.failureReason);
    }

    throw new AppError("INTERNAL");
  }

  const { failureReason: _failureReason, ...publicReceipt } = receipt;

  return {
    httpStatus: interpreted.httpStatus,
    isDuplicate: interpreted.isDuplicate,
    transaction: publicReceipt,
  };
}
