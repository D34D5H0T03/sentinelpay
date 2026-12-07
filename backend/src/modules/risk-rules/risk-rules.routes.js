import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { getParams, list, putParams, update } from "./risk-rules.controller.js";
import {
  replaceRiskParamsSchema,
  riskRuleIdParamsSchema,
  updateRiskRuleSchema,
} from "./risk-rules.schemas.js";

const router = Router();

router.use(authenticate);

router.get(
  "/",
  requireRole(ROLES.ADMIN, ROLES.FRAUD_ANALYST, ROLES.AUDITOR),
  list,
);

router.patch(
  "/:id",
  requireRole(ROLES.ADMIN),
  validate(riskRuleIdParamsSchema, "params"),
  validate(updateRiskRuleSchema),
  update,
);

router.get(
  "/:id/params",
  requireRole(ROLES.ADMIN, ROLES.FRAUD_ANALYST, ROLES.AUDITOR),
  validate(riskRuleIdParamsSchema, "params"),
  getParams,
);

router.put(
  "/:id/params",
  requireRole(ROLES.ADMIN),
  validate(riskRuleIdParamsSchema, "params"),
  validate(replaceRiskParamsSchema),
  putParams,
);

export default router;
