import { db } from "../../config/db.js";
import { LEDGER_SIDES, TXN_STATUSES } from "../../lib/constants.js";
import {
  AppError,
  POST_TRANSFER_ERROR_CODES,
  REVERSE_TRANSACTION_ERROR_MAP,
} from "../../lib/errors.js";
import { addMoney, isPositiveMoney, normalizeMoney } from "../../lib/money.js";

import {
  callPostTransfer,
  callReverseTransaction,
  findLedgerJournalByIdOrRef,
  findPostingReceiptByTxnId,
  findReversalReceiptByTxnId,
  listJournalEntries,
  listLedgerAccounts as listLedgerAccountsRepo,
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

/**
 * Translate sp_reverse_transaction OUT parameters into either a success
 * descriptor or a catalogue AppError.
 */
export function interpretReverseOutcome(outcome) {
  if (
    outcome?.result === TXN_STATUSES.COMPLETED &&
    outcome?.message === "OK" &&
    outcome?.reversalTxnId
  ) {
    return {
      httpStatus: 201,
      reversalTxnId: outcome.reversalTxnId,
    };
  }

  const mappedCode = REVERSE_TRANSACTION_ERROR_MAP[outcome?.message];
  if (mappedCode) {
    if (outcome.message === "REASON_REQUIRED") {
      throw new AppError(mappedCode, {
        message: "Reversal reason is required.",
        details: [{ field: "reason", message: "Reversal reason is required." }],
      });
    }

    if (outcome.message === "ORIGINAL_NOT_FOUND") {
      throw new AppError(mappedCode, {
        message: "Transaction was not found.",
      });
    }

    throw new AppError(mappedCode);
  }

  console.error("Unexpected sp_reverse_transaction failure:", outcome);
  throw new AppError("INTERNAL");
}

/**
 * Execute an administrative transaction reversal via sp_reverse_transaction and
 * return the created reversal confirmation payload.
 */
export async function reverseTransactionInLedger({
  originalTxnId,
  adminUserId,
  reason,
}) {
  const rawOutcome = await callReverseTransaction({
    originalTxnId,
    adminUserId,
    reason,
  });

  const interpreted = interpretReverseOutcome(rawOutcome);
  const reversal = await findReversalReceiptByTxnId(
    db,
    interpreted.reversalTxnId,
  );

  if (!reversal) {
    throw new AppError("INTERNAL");
  }

  return {
    httpStatus: interpreted.httpStatus,
    reversal,
  };
}

// List all ledger accounts with derived balances (SYSTEM accounts first).
export async function getLedgerAccounts(conn = db) {
  return listLedgerAccountsRepo(conn);
}

// Compute the system-wide trial balance across all ledger accounts.
export async function getTrialBalance(conn = db) {
  const accounts = await listLedgerAccountsRepo(conn);

  let trialBalance = "0.00";
  for (const account of accounts) {
    trialBalance = addMoney(trialBalance, account.balance);
  }

  return {
    accounts,
    trialBalance,
    isBalanced: trialBalance === "0.00",
  };
}

// Inspect one journal (by journal_id or TX- reference_no) with balanced entry totals.
export async function getJournalDetail(identifier, conn = db) {
  const journal = await findLedgerJournalByIdOrRef(conn, identifier);

  if (!journal) {
    throw new AppError("NOT_FOUND");
  }

  const entries = await listJournalEntries(conn, journal.journalId);

  let totalDebit = "0.00";
  let totalCredit = "0.00";

  for (const entry of entries) {
    if (entry.side === LEDGER_SIDES.DEBIT) {
      totalDebit = addMoney(totalDebit, entry.amount);
    } else if (entry.side === LEDGER_SIDES.CREDIT) {
      totalCredit = addMoney(totalCredit, entry.amount);
    }
  }

  return {
    ...journal,
    entries,
    totalDebit,
    totalCredit,
    isBalanced: entries.length >= 2 && totalDebit === totalCredit,
  };
}
