import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  deleteWalletLimit,
  listWalletLimits,
  listWallets,
  patchWalletLimit,
  patchWalletStatus,
  postFloatLoad,
  postWalletLimit,
} from "./admin.controller.js";
import {
  addWalletLimitSchema,
  adminWalletIdParamsSchema,
  adminWalletsQuerySchema,
  deleteWalletLimitParamsSchema,
  endWalletLimitSchema,
  floatLoadSchema,
  updateWalletStatusSchema,
} from "./admin.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));

router.post("/float-load", validate(floatLoadSchema), postFloatLoad);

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

export default router;
