import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import {
  KYC_STATUSES,
  LIMIT_TYPES,
  ROLES,
  SUPPORT_REQUEST_STATUSES,
  SUPPORT_REQUEST_TYPES,
  TXN_STATUSES,
  TXN_TYPES,
  WALLET_STATUSES,
  WALLET_TYPES,
} from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { normalizeMoney, toPaisa } from "../../lib/money.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import { applyAdminHolderKyc } from "../admin/admin.service.js";
import { recordAudit } from "../audit/audit.service.js";
import { openSupportFraudCase } from "../fraud/fraud.service.js";
import { reverseTransactionInLedger } from "../ledger/ledger.service.js";
import {
  addWalletLimit,
  getWalletDetail,
  setWalletStatus,
} from "../wallets/wallets.service.js";
import {
  cancelSupportRequestRow,
  findCustomerTransactionForSupport,
  findCustomerWalletForSupport,
  findHolderKycForSupport,
  findSupportRequestById,
  hasOpenDuplicateSupportRequest,
  insertSupportRequest,
  listSupportRequestsForCustomer,
  listSupportRequestsQueue,
  resolveSupportRequestRow,
} from "./support.repository.js";

const REVERSIBLE_CUSTOMER_TYPES = new Set([
  TXN_TYPES.SEND_MONEY,
  TXN_TYPES.CASH_OUT,
  TXN_TYPES.SELF_TRANSFER,
]);

function getDhakaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function getLimitBandKey(limitType) {
  if (limitType === LIMIT_TYPES.PER_TXN) return "perTxn";
  if (limitType === LIMIT_TYPES.DAILY) return "daily";
  return "monthly";
}

function isAdminUser(user) {
  return Array.isArray(user?.roles) && user.roles.includes(ROLES.ADMIN);
}

export async function createSupportRequest(user, payload) {
  const holderId = user?.holder?.id;
  if (!holderId) {
    throw new AppError("FORBIDDEN", {
      message: "Only customer account holders can create support requests.",
    });
  }

  return withTransaction(async (conn) => {
    const requestType = payload.requestType;
    let walletId = payload.walletId ?? null;
    const transactionId = payload.transactionId ?? null;
    const limitType = payload.limitType ?? null;
    let requestedAmount = payload.requestedAmount
      ? normalizeMoney(payload.requestedAmount)
      : null;

    if (requestType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL) {
      const txn = await findCustomerTransactionForSupport(
        conn,
        transactionId,
        holderId,
      );
      if (!txn) {
        throw new AppError("NOT_FOUND", {
          message: "Transaction was not found for your account.",
        });
      }
      if (
        txn.status !== TXN_STATUSES.COMPLETED ||
        !REVERSIBLE_CUSTOMER_TYPES.has(txn.typeCode)
      ) {
        throw new AppError("NOT_REVERSIBLE", {
          message:
            "Only completed send-money, cash-out, or self-transfer transactions can be requested for reversal.",
        });
      }
      walletId =
        txn.sourceHolderId === holderId ? txn.sourceWalletId : txn.destWalletId;
    } else if (requestType === SUPPORT_REQUEST_TYPES.FRAUD_CHECK) {
      if (walletId !== null) {
        const wallet = await findCustomerWalletForSupport(
          conn,
          walletId,
          holderId,
        );
        if (!wallet) {
          throw new AppError("NOT_FOUND", {
            message: "Wallet was not found for your account.",
          });
        }
      }
      if (transactionId !== null) {
        const txn = await findCustomerTransactionForSupport(
          conn,
          transactionId,
          holderId,
        );
        if (!txn) {
          throw new AppError("NOT_FOUND", {
            message: "Transaction was not found for your account.",
          });
        }
        if (walletId === null) {
          walletId =
            txn.sourceHolderId === holderId
              ? txn.sourceWalletId
              : txn.destWalletId;
        }
      }
    } else if (requestType === SUPPORT_REQUEST_TYPES.KYC_REVIEW) {
      const holder = await findHolderKycForSupport(conn, holderId);
      if (!holder) {
        throw new AppError("NOT_FOUND");
      }
      if (holder.kycStatus === KYC_STATUSES.VERIFIED) {
        throw new AppError("CONFLICT", {
          message: "Your KYC status is already verified.",
        });
      }
    } else if (requestType === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE) {
      const wallet = await findCustomerWalletForSupport(
        conn,
        walletId,
        holderId,
      );
      if (!wallet) {
        throw new AppError("NOT_FOUND", {
          message: "Wallet was not found for your account.",
        });
      }
      if (wallet.walletType !== WALLET_TYPES.PERSONAL) {
        throw new AppError("FORBIDDEN", {
          message: "Limit increase requests apply only to personal wallets.",
        });
      }
      if (wallet.status === WALLET_STATUSES.CLOSED) {
        throw new AppError("SOURCE_WALLET_NOT_ACTIVE", {
          message: "Closed wallets cannot request limit increases.",
        });
      }
      const detail = await getWalletDetail(user, walletId, conn);
      const band = detail?.limits?.[getLimitBandKey(limitType)] ?? null;
      const ceiling = band?.ceilingMax ?? null;
      if (ceiling !== null && toPaisa(requestedAmount) <= toPaisa(ceiling)) {
        throw new AppError("VALIDATION_ERROR", {
          message: `Requested limit (${requestedAmount}) must exceed your current ceiling (${ceiling}). Set lower personal caps on your wallet page.`,
          details: [
            {
              field: "requestedAmount",
              message: `Requested limit (${requestedAmount}) must exceed your current ceiling (${ceiling}).`,
            },
          ],
        });
      }
    } else if (requestType === SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE) {
      const wallet = await findCustomerWalletForSupport(
        conn,
        walletId,
        holderId,
      );
      if (!wallet) {
        throw new AppError("NOT_FOUND", {
          message: "Wallet was not found for your account.",
        });
      }
      if (wallet.status !== WALLET_STATUSES.FROZEN) {
        throw new AppError("CONFLICT", {
          message: "Only frozen wallets can be requested for unfreezing.",
        });
      }
    }

    const isDup = await hasOpenDuplicateSupportRequest(conn, {
      holderId,
      requestType,
      walletId:
        requestType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL
          ? null
          : walletId,
      transactionId,
      limitType,
    });
    if (isDup) {
      throw new AppError("CONFLICT", {
        message: "An open support request already exists for this target.",
      });
    }

    const dhakaYear = getDhakaToday().slice(0, 4);
    const { requestId, requestNo } = await insertSupportRequest(conn, {
      dhakaYear,
      requesterUserId: user.id,
      holderId,
      requestType,
      walletId,
      transactionId,
      limitType,
      requestedAmount,
      reason: payload.reason,
    });

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "CREATE_SUPPORT_REQUEST",
      entityType: "SUPPORT_REQUEST",
      entityId: requestId,
      oldValues: null,
      newValues: {
        requestNo,
        requestType,
        walletId,
        transactionId,
        limitType,
        requestedAmount,
      },
    });

    return findSupportRequestById(conn, requestId);
  });
}

export async function listMySupportRequests(user, query, conn = db) {
  const { page, pageSize, offset } = getPagination(query);
  const { items, total } = await listSupportRequestsForCustomer(conn, user.id, {
    status: query.status,
    requestType: query.requestType,
    pageSize,
    offset,
  });
  return buildPagination(items, page, pageSize, total);
}

export async function cancelSupportRequest(user, requestId) {
  return withTransaction(async (conn) => {
    const existing = await findSupportRequestById(conn, requestId, {
      forUpdate: true,
    });
    if (!existing || existing.requesterUserId !== user.id) {
      throw new AppError("NOT_FOUND", {
        message: "Support request was not found.",
      });
    }
    if (existing.status !== SUPPORT_REQUEST_STATUSES.OPEN) {
      throw new AppError("CONFLICT", {
        message: "Only OPEN support requests can be cancelled.",
      });
    }

    await cancelSupportRequestRow(conn, requestId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "CANCEL_SUPPORT_REQUEST",
      entityType: "SUPPORT_REQUEST",
      entityId: requestId,
      oldValues: { status: existing.status },
      newValues: { status: SUPPORT_REQUEST_STATUSES.CANCELLED },
    });

    return findSupportRequestById(conn, requestId);
  });
}

export async function listSupportQueue(user, query, conn = db) {
  const admin = isAdminUser(user);
  if (
    !admin &&
    query.requestType &&
    query.requestType !== SUPPORT_REQUEST_TYPES.FRAUD_CHECK
  ) {
    throw new AppError("FORBIDDEN", {
      message: "Fraud analysts can only review FRAUD_CHECK support requests.",
    });
  }

  const { page, pageSize, offset } = getPagination(query);
  const { items, total } = await listSupportRequestsQueue(conn, {
    status: query.status,
    requestType: query.requestType,
    fraudCheckOnly: !admin,
    search: query.search,
    pageSize,
    offset,
  });
  return buildPagination(items, page, pageSize, total);
}

export async function resolveSupportRequest(
  user,
  requestId,
  { decision, resolutionNote, executeAction = true, effectiveTo = null },
) {
  const admin = isAdminUser(user);

  const initial = await findSupportRequestById(db, requestId);
  if (!initial) {
    throw new AppError("NOT_FOUND", {
      message: "Support request was not found.",
    });
  }
  if (!admin && initial.requestType !== SUPPORT_REQUEST_TYPES.FRAUD_CHECK) {
    throw new AppError("FORBIDDEN", {
      message: "Only administrators can resolve this support request type.",
    });
  }
  if (initial.status !== SUPPORT_REQUEST_STATUSES.OPEN) {
    throw new AppError("CONFLICT", {
      message: "This support request has already been resolved or cancelled.",
    });
  }

  let linkedReversalTxnId = null;

  // Stored procedure sp_reverse_transaction manages its own transaction; execute before final status update.
  if (
    decision === SUPPORT_REQUEST_STATUSES.APPROVED &&
    executeAction &&
    initial.requestType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL
  ) {
    const { reversal } = await reverseTransactionInLedger({
      originalTxnId: initial.transactionId,
      adminUserId: user.id,
      reason: `Support ${initial.requestNo}: ${resolutionNote}`.slice(0, 255),
    });
    linkedReversalTxnId = reversal.reversalTransactionId;
  }

  return withTransaction(async (conn) => {
    const existing = await findSupportRequestById(conn, requestId, {
      forUpdate: true,
    });
    if (!existing) {
      throw new AppError("NOT_FOUND", {
        message: "Support request was not found.",
      });
    }
    if (!admin && existing.requestType !== SUPPORT_REQUEST_TYPES.FRAUD_CHECK) {
      throw new AppError("FORBIDDEN", {
        message: "Only administrators can resolve this support request type.",
      });
    }
    if (existing.status !== SUPPORT_REQUEST_STATUSES.OPEN) {
      throw new AppError("CONFLICT", {
        message: "This support request has already been resolved or cancelled.",
      });
    }

    let linkedCaseId = null;

    if (decision === SUPPORT_REQUEST_STATUSES.APPROVED && executeAction) {
      switch (existing.requestType) {
        case SUPPORT_REQUEST_TYPES.KYC_REVIEW: {
          await applyAdminHolderKyc(
            conn,
            user,
            existing.holderId,
            KYC_STATUSES.VERIFIED,
          );
          break;
        }
        case SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE: {
          const result = await setWalletStatus(
            existing.walletId,
            WALLET_STATUSES.ACTIVE,
            conn,
          );
          if (result.oldStatus !== result.newStatus) {
            await recordAudit(conn, {
              actorUserId: user.id,
              action: "UPDATE_WALLET_STATUS",
              entityType: "WALLET",
              entityId: existing.walletId,
              oldValues: { status: result.oldStatus },
              newValues: {
                status: result.newStatus,
                supportRequestNo: existing.requestNo,
              },
            });
          }
          break;
        }
        case SUPPORT_REQUEST_TYPES.LIMIT_INCREASE: {
          const effectiveFrom = getDhakaToday();
          const createdLimit = await addWalletLimit(
            existing.walletId,
            {
              limitType: existing.limitType,
              maxAmount: existing.requestedAmount,
              effectiveFrom,
              effectiveTo: effectiveTo ?? null,
            },
            conn,
          );
          await recordAudit(conn, {
            actorUserId: user.id,
            action: "ADD_WALLET_LIMIT",
            entityType: "WALLET_LIMIT",
            entityId: existing.walletId,
            oldValues: null,
            newValues: {
              ...createdLimit,
              supportRequestNo: existing.requestNo,
            },
          });
          break;
        }
        case SUPPORT_REQUEST_TYPES.FRAUD_CHECK: {
          const opened = await openSupportFraudCase(conn, {
            actorUserId: user.id,
            assignedAnalystId: !admin ? user.id : null,
            note: `Support ${existing.requestNo}: ${existing.reason} | Resolution: ${resolutionNote}`,
          });
          linkedCaseId = opened.caseId;
          break;
        }
        case SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL: {
          // sp_reverse_transaction already records TRANSACTION_REVERSED atomically.
          break;
        }
        default:
          break;
      }
    }

    await resolveSupportRequestRow(conn, {
      requestId,
      status: decision,
      reviewedByUserId: user.id,
      resolutionNote,
      linkedCaseId,
      linkedReversalTxnId,
    });

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "RESOLVE_SUPPORT_REQUEST",
      entityType: "SUPPORT_REQUEST",
      entityId: requestId,
      oldValues: { status: existing.status },
      newValues: {
        status: decision,
        resolutionNote,
        executeAction,
        ...(linkedCaseId !== null ? { linkedCaseId } : {}),
        ...(linkedReversalTxnId !== null ? { linkedReversalTxnId } : {}),
      },
    });

    return findSupportRequestById(conn, requestId);
  });
}
