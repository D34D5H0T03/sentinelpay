import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  getAlert,
  listAlerts,
  patchAlert,
  postRunFraudRules,
} from "./fraud.controller.js";
import {
  alertIdParamsSchema,
  listAlertsQuerySchema,
  runFraudRulesSchema,
  updateAlertSchema,
} from "./fraud.schemas.js";

const router = Router();

router.use(authenticate);

router.post(
  "/run",
  requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN),
  validate(runFraudRulesSchema),
  postRunFraudRules,
);

router.get(
  "/alerts",
  requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN),
  validate(listAlertsQuerySchema, "query"),
  listAlerts,
);

router.get(
  "/alerts/:id",
  requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN),
  validate(alertIdParamsSchema, "params"),
  getAlert,
);

router.patch(
  "/alerts/:id",
  requireRole(ROLES.FRAUD_ANALYST),
  validate(alertIdParamsSchema, "params"),
  validate(updateAlertSchema),
  patchAlert,
);

export default router;
