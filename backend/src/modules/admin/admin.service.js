import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import {
  HOLDER_TYPES,
  KYC_STATUSES,
  ROLES,
  TXN_TYPES,
  USER_STATUSES,
  WALLET_TYPES,
} from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { isPositiveMoney } from "../../lib/money.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";
import { hashPassword } from "../../lib/password.js";

import {
  listLatestAuditLogs,
  recordAudit,
} from "../audit/audit.service.js";
import {
  getTrialBalance,
  postTransfer,
  reverseTransactionInLedger,
} from "../ledger/ledger.service.js";
import { getDailyVolumeReport } from "../reports/reports.service.js";
import {
  addWalletLimit as addWalletLimitInWallets,
  deleteFutureWalletLimit as deleteFutureWalletLimitInWallets,
  endWalletLimit as endWalletLimitInWallets,
  findWalletByNo,
  getGlobalLimitSchedule,
  listAllWallets,
  listWalletLimitsForAdmin,
  openAgentFloatWallet,
  setWalletStatus as setWalletStatusInWallets,
  updateGlobalLimitTier,
} from "../wallets/wallets.service.js";
import {
  findAgentByHolderId,
  findDashboardStats,
  findHolderById,
  findRolesByNames,
  findUserDetailById,
  findUserPhoneExists,
  insertAccountHolderRecord,
  insertAgentProfileRecord,
  insertUserRecord,
  listAgents as listAgentsRepo,
  listAllTransactions as listAllTransactionsRepo,
  listHolders as listHoldersRepo,
  listUsers as listUsersRepo,
  replaceUserRoles,
  updateAgentProfileRow,
  updateHolderKycRow,
  updateUserStatusRow,
} from "./admin.repository.js";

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

// Return global KYC-tier default limits across UNVERIFIED, VERIFIED, and REJECTED tiers.
export async function getAdminGlobalLimits() {
  return getGlobalLimitSchedule();
}

// Update global PER_TXN, DAILY, and MONTHLY limits for a KYC tier inside an audited transaction.
export async function updateAdminGlobalLimits(user, kycStatus, payload) {
  return withTransaction(async (conn) => {
    const { previous, updated } = await updateGlobalLimitTier(
      kycStatus,
      payload,
      user.id,
      conn,
    );

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_GLOBAL_WALLET_LIMITS",
      entityType: "GLOBAL_WALLET_LIMITS",
      entityId: kycStatus === "UNVERIFIED" ? 1 : kycStatus === "VERIFIED" ? 2 : 3,
      oldValues: { kycStatus, ...previous },
      newValues: { kycStatus, ...updated },
    });

    return {
      kycStatus,
      ...updated,
    };
  });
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

// List users with roles and holder summary.
export async function getAdminUsers(query) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listUsersRepo(db, {
    role: query.role,
    status: query.status,
    search: query.search,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// View full detail for one user (profile, roles, holder, wallets, recent activity).
export async function getAdminUserDetail(userId) {
  const detail = await findUserDetailById(db, userId);

  if (!detail) {
    throw new AppError("NOT_FOUND");
  }

  return detail;
}

// Create a staff account (ADMIN, FRAUD_ANALYST, AUDITOR) inside an audited transaction.
export async function createStaffUser(user, { phone, email = null, password, roles }) {
  const passwordHash = await hashPassword(password);

  try {
    return await withTransaction(async (conn) => {
      if (await findUserPhoneExists(conn, phone)) {
        throw new AppError("PHONE_ALREADY_REGISTERED");
      }

      const roleRows = await findRolesByNames(conn, roles);
      if (roleRows.length !== roles.length) {
        throw new Error("One or more requested roles are missing in database.");
      }

      const newUserId = await insertUserRecord(conn, {
        phone,
        email,
        passwordHash,
      });

      await replaceUserRoles(
        conn,
        newUserId,
        roleRows.map((r) => r.roleId),
      );

      await recordAudit(conn, {
        actorUserId: user.id,
        action: "CREATE_STAFF_USER",
        entityType: "USER",
        entityId: newUserId,
        oldValues: null,
        newValues: { userId: newUserId, phone, email, roles },
      });

      return findUserDetailById(conn, newUserId);
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      if (typeof error.message === "string" && error.message.includes("uq_users_phone")) {
        throw new AppError("PHONE_ALREADY_REGISTERED", { cause: error });
      }
      throw new AppError("CONFLICT", {
        message: "Phone number or email is already registered.",
        cause: error,
      });
    }

    throw error;
  }
}

// Update user account status (ACTIVE, LOCKED, SUSPENDED) inside an audited transaction.
export async function updateAdminUserStatus(user, targetUserId, { status }) {
  if (Number(targetUserId) === Number(user.id) && status !== USER_STATUSES.ACTIVE) {
    throw new AppError("CONFLICT", {
      message: "You cannot lock or suspend your own active admin account.",
    });
  }

  return withTransaction(async (conn) => {
    const existing = await findUserDetailById(conn, targetUserId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    if (existing.status !== status) {
      await updateUserStatusRow(conn, targetUserId, status);

      await recordAudit(conn, {
        actorUserId: user.id,
        action: "UPDATE_USER_STATUS",
        entityType: "USER",
        entityId: targetUserId,
        oldValues: { status: existing.status },
        newValues: { status },
      });
    }

    return findUserDetailById(conn, targetUserId);
  });
}

// Replace a user's roles inside an audited transaction.
export async function replaceAdminUserRoles(user, targetUserId, { roles }) {
  if (Number(targetUserId) === Number(user.id) && !roles.includes(ROLES.ADMIN)) {
    throw new AppError("CONFLICT", {
      message: "You cannot remove the ADMIN role from your own account.",
    });
  }

  return withTransaction(async (conn) => {
    const existing = await findUserDetailById(conn, targetUserId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    const roleRows = await findRolesByNames(conn, roles);
    if (roleRows.length !== roles.length) {
      throw new Error("One or more requested roles are missing in database.");
    }

    await replaceUserRoles(
      conn,
      targetUserId,
      roleRows.map((r) => r.roleId),
    );

    const updated = await findUserDetailById(conn, targetUserId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_USER_ROLES",
      entityType: "USER",
      entityId: targetUserId,
      oldValues: { roles: existing.roles },
      newValues: { roles: updated.roles },
    });

    return updated;
  });
}

// Paginated KYC queue across account holders.
export async function getAdminHolders(query) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listHoldersRepo(db, {
    kycStatus: query.kycStatus,
    holderType: query.holderType,
    search: query.search,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Transactional helper to update a holder's KYC status and record audit log.
export async function applyAdminHolderKyc(conn, user, holderId, kycStatus) {
  const existing = await findHolderById(conn, holderId);

  if (!existing) {
    throw new AppError("NOT_FOUND");
  }

  if (existing.kycStatus !== kycStatus) {
    await updateHolderKycRow(conn, holderId, kycStatus);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_HOLDER_KYC",
      entityType: "HOLDER",
      entityId: holderId,
      oldValues: { kycStatus: existing.kycStatus },
      newValues: { kycStatus },
    });
  }

  return findHolderById(conn, holderId);
}

// Approve or reject a holder's KYC status inside an audited transaction.
export async function updateAdminHolderKyc(user, holderId, { kycStatus }) {
  return withTransaction((conn) =>
    applyAdminHolderKyc(conn, user, holderId, kycStatus),
  );
}

// List all agents with profile and float wallet details.
export async function getAdminAgents() {
  return listAgentsRepo(db);
}

// Onboard an agent atomically: user, AGENT role, holder, agent profile, float wallet, and audit log.
export async function createAgent(user, payload) {
  const passwordHash = await hashPassword(payload.password);

  try {
    return await withTransaction(async (conn) => {
      if (await findUserPhoneExists(conn, payload.phone)) {
        throw new AppError("PHONE_ALREADY_REGISTERED");
      }

      const roleRows = await findRolesByNames(conn, [ROLES.AGENT]);
      if (roleRows.length !== 1) {
        throw new Error("Required AGENT role is missing in database.");
      }

      const newUserId = await insertUserRecord(conn, {
        phone: payload.phone,
        email: payload.email ?? null,
        passwordHash,
      });

      await replaceUserRoles(conn, newUserId, [roleRows[0].roleId]);

      const holderId = await insertAccountHolderRecord(conn, {
        userId: newUserId,
        holderType: HOLDER_TYPES.AGENT,
        fullName: payload.fullName,
        dateOfBirth: payload.dateOfBirth,
        address: payload.address,
        kycStatus: KYC_STATUSES.VERIFIED,
      });

      await insertAgentProfileRecord(conn, {
        holderId,
        agentCode: payload.agentCode,
        outletName: payload.outletName,
        district: payload.district,
        commissionRate: payload.commissionRate,
      });

      const floatWalletId = await openAgentFloatWallet(conn, {
        holderId,
        walletNo: payload.agentCode,
        label: "Float",
      });

      await recordAudit(conn, {
        actorUserId: user.id,
        action: "CREATE_AGENT",
        entityType: "AGENT",
        entityId: holderId,
        oldValues: null,
        newValues: {
          userId: newUserId,
          holderId,
          phone: payload.phone,
          agentCode: payload.agentCode,
          outletName: payload.outletName,
          district: payload.district,
          commissionRate: payload.commissionRate,
          floatWalletId,
        },
      });

      return findAgentByHolderId(conn, holderId);
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      if (typeof error.message === "string" && error.message.includes("uq_users_phone")) {
        throw new AppError("PHONE_ALREADY_REGISTERED", { cause: error });
      }
      throw new AppError("CONFLICT", {
        message: "Phone, email, or agent code already exists.",
        cause: error,
      });
    }

    throw error;
  }
}

// Update an agent's outlet details or commission rate inside an audited transaction.
export async function updateAgentProfile(user, holderId, payload) {
  return withTransaction(async (conn) => {
    const existing = await findAgentByHolderId(conn, holderId);

    if (!existing) {
      throw new AppError("NOT_FOUND");
    }

    const nextOutletName =
      payload.outletName ?? existing.agentProfile.outletName;
    const nextDistrict = payload.district ?? existing.agentProfile.district;
    const nextCommissionRate =
      payload.commissionRate ?? existing.agentProfile.commissionRate;

    await updateAgentProfileRow(conn, holderId, {
      outletName: nextOutletName,
      district: nextDistrict,
      commissionRate: nextCommissionRate,
    });

    const updated = await findAgentByHolderId(conn, holderId);

    await recordAudit(conn, {
      actorUserId: user.id,
      action: "UPDATE_AGENT_PROFILE",
      entityType: "AGENT",
      entityId: holderId,
      oldValues: existing.agentProfile,
      newValues: updated.agentProfile,
    });

    return updated;
  });
}

// Platform-wide transaction search for ADMIN and AUDITOR.
export async function getAdminTransactions(query) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listAllTransactionsRepo(db, {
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

// Admin dashboard KPIs, 14-day daily volume, ledger balance status, and latest audit logs.
export async function getAdminDashboard() {
  const [stats, volumeReport, tb, latestAudit] = await Promise.all([
    findDashboardStats(db),
    getDailyVolumeReport({}, db),
    getTrialBalance(db),
    listLatestAuditLogs(5, db),
  ]);

  return {
    stats,
    dailyVolume: volumeReport.days,
    ledgerBalanced: tb.isBalanced,
    trialBalance: tb.trialBalance,
    latestAudit,
  };
}

// Reverse a completed transaction via sp_reverse_transaction; successful calls
// audit atomically inside the procedure, while expected rejections are audited here.
export async function reverseAdminTransaction(user, transactionId, { reason }) {
  try {
    const { reversal } = await reverseTransactionInLedger({
      originalTxnId: transactionId,
      adminUserId: user.id,
      reason,
    });

    return reversal;
  } catch (error) {
    if (error instanceof AppError && error.status < 500) {
      await recordAudit(null, {
        actorUserId: user.id,
        action: "TRANSACTION_REVERSAL_REJECTED",
        entityType: "TRANSACTION",
        entityId: transactionId,
        oldValues: null,
        newValues: {
          errorCode: error.code,
          reason,
        },
      });
    }

    throw error;
  }
}
