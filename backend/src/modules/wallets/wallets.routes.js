import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  deleteSelfLimit,
  getGlobalLimits,
  getStatement,
  getWallet,
  listWallets,
  lookupWallet,
  openWallet,
  putSelfLimits,
  renameWallet,
} from "./wallets.controller.js";
import {
  lookupWalletQuerySchema,
  openWalletSchema,
  renameWalletSchema,
  selfLimitTypeParamsSchema,
  selfWalletLimitsSchema,
  walletIdParamsSchema,
  walletStatementQuerySchema,
} from "./wallets.schemas.js";

const router = Router();

router.use(authenticate);

// List the logged-in customer's own wallets.
router.get("/", requireRole(ROLES.CUSTOMER), listWallets);

// Open an additional personal wallet for the logged-in customer.
router.post(
  "/",
  requireRole(ROLES.CUSTOMER),
  validate(openWalletSchema),
  openWallet,
);

// Recipient check and global limit schedule must sit before /:id.
router.get("/lookup", validate(lookupWalletQuerySchema, "query"), lookupWallet);
router.get("/global-limits", getGlobalLimits);

// Wallet detail with limits and usage (owner, admin, or auditor).
router.get(
  "/:id",
  requireRole(ROLES.CUSTOMER, ROLES.ADMIN, ROLES.AUDITOR),
  validate(walletIdParamsSchema, "params"),
  getWallet,
);

// Rename an owned wallet's label.
router.patch(
  "/:id",
  requireRole(ROLES.CUSTOMER),
  validate(walletIdParamsSchema, "params"),
  validate(renameWalletSchema),
  renameWallet,
);

// Update or clear customer self-limits on an owned PERSONAL wallet (enforced <= ceiling).
router.put(
  "/:id/self-limits",
  requireRole(ROLES.CUSTOMER),
  validate(walletIdParamsSchema, "params"),
  validate(selfWalletLimitsSchema),
  putSelfLimits,
);

router.delete(
  "/:id/self-limits/:type",
  requireRole(ROLES.CUSTOMER),
  validate(selfLimitTypeParamsSchema, "params"),
  deleteSelfLimit,
);

// Paginated statement from v_wallet_statement (owner, admin, or auditor).
router.get(
  "/:id/statement",
  requireRole(ROLES.CUSTOMER, ROLES.ADMIN, ROLES.AUDITOR),
  validate(walletIdParamsSchema, "params"),
  validate(walletStatementQuerySchema, "query"),
  getStatement,
);

export default router;
