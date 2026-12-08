import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  dashboard,
  deleteWalletLimit,
  getGlobalLimits,
  getUser,
  listAgents,
  listHolders,
  listTransactions,
  listUsers,
  listWalletLimits,
  listWallets,
  patchAgent,
  patchHolderKyc,
  patchUserStatus,
  patchWalletLimit,
  patchWalletStatus,
  postAgent,
  postFloatLoad,
  postReverseTransaction,
  postUser,
  postWalletLimit,
  putGlobalLimits,
  putUserRoles,
} from "./admin.controller.js";
import {
  addWalletLimitSchema,
  adminAgentIdParamsSchema,
  adminHolderIdParamsSchema,
  adminHoldersQuerySchema,
  adminTransactionIdParamsSchema,
  adminTransactionsQuerySchema,
  adminUserIdParamsSchema,
  adminUsersQuerySchema,
  adminWalletIdParamsSchema,
  adminWalletsQuerySchema,
  createAgentSchema,
  createStaffUserSchema,
  deleteWalletLimitParamsSchema,
  endWalletLimitSchema,
  floatLoadSchema,
  globalLimitTierParamsSchema,
  replaceUserRolesSchema,
  reverseTransactionSchema,
  updateAgentSchema,
  updateGlobalLimitsSchema,
  updateHolderKycSchema,
  updateUserStatusSchema,
  updateWalletStatusSchema,
} from "./admin.schemas.js";

const router = Router();

router.use(authenticate);

// Shared read-only transaction search for ADMIN and AUDITOR.
router.get(
  "/transactions",
  requireRole(ROLES.ADMIN, ROLES.AUDITOR),
  validate(adminTransactionsQuerySchema, "query"),
  listTransactions,
);

// All remaining /admin routes require ADMIN.
router.use(requireRole(ROLES.ADMIN));

router.get("/dashboard", dashboard);
router.post("/float-load", validate(floatLoadSchema), postFloatLoad);

router.get("/users", validate(adminUsersQuerySchema, "query"), listUsers);
router.get("/users/:id", validate(adminUserIdParamsSchema, "params"), getUser);
router.post("/users", validate(createStaffUserSchema), postUser);
router.patch(
  "/users/:id",
  validate(adminUserIdParamsSchema, "params"),
  validate(updateUserStatusSchema),
  patchUserStatus,
);
router.put(
  "/users/:id/roles",
  validate(adminUserIdParamsSchema, "params"),
  validate(replaceUserRolesSchema),
  putUserRoles,
);

router.get("/holders", validate(adminHoldersQuerySchema, "query"), listHolders);
router.patch(
  "/holders/:id/kyc",
  validate(adminHolderIdParamsSchema, "params"),
  validate(updateHolderKycSchema),
  patchHolderKyc,
);

router.get("/agents", listAgents);
router.post("/agents", validate(createAgentSchema), postAgent);
router.patch(
  "/agents/:id",
  validate(adminAgentIdParamsSchema, "params"),
  validate(updateAgentSchema),
  patchAgent,
);

router.get("/wallets", validate(adminWalletsQuerySchema, "query"), listWallets);
router.patch(
  "/wallets/:id/status",
  validate(adminWalletIdParamsSchema, "params"),
  validate(updateWalletStatusSchema),
  patchWalletStatus,
);
router.get(
  "/wallets/:id/limits",
  validate(adminWalletIdParamsSchema, "params"),
  listWalletLimits,
);
router.post(
  "/wallets/:id/limits",
  validate(adminWalletIdParamsSchema, "params"),
  validate(addWalletLimitSchema),
  postWalletLimit,
);
router.patch(
  "/wallets/:id/limits",
  validate(adminWalletIdParamsSchema, "params"),
  validate(endWalletLimitSchema),
  patchWalletLimit,
);
router.delete(
  "/wallets/:id/limits/:type/:from",
  validate(deleteWalletLimitParamsSchema, "params"),
  deleteWalletLimit,
);

router.get("/global-limits", getGlobalLimits);
router.put(
  "/global-limits/:kycStatus",
  validate(globalLimitTierParamsSchema, "params"),
  validate(updateGlobalLimitsSchema),
  putGlobalLimits,
);

router.post(
  "/transactions/:id/reverse",
  validate(adminTransactionIdParamsSchema, "params"),
  validate(reverseTransactionSchema),
  postReverseTransaction,
);

export default router;
