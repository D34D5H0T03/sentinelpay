import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  getAlert,
  getCase,
  getStats,
  listAlerts,
  listCases,
  patchAlert,
  patchCase,
  postCase,
  postCaseEvent,
  postCloseCase,
  postRunFraudRules,
} from "./fraud.controller.js";
import {
  addCaseEventSchema,
  alertIdParamsSchema,
  caseIdParamsSchema,
  closeCaseSchema,
  createCaseSchema,
  listAlertsQuerySchema,
  listCasesQuerySchema,
  runFraudRulesSchema,
  updateAlertSchema,
  updateCaseSchema,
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

router.get(
  "/cases",
  requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN),
  validate(listCasesQuerySchema, "query"),
  listCases,
);

router.post(
  "/cases",
  requireRole(ROLES.FRAUD_ANALYST),
  validate(createCaseSchema),
  postCase,
);

router.get(
  "/cases/:id",
  requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN),
  validate(caseIdParamsSchema, "params"),
  getCase,
);

router.patch(
  "/cases/:id",
  requireRole(ROLES.FRAUD_ANALYST),
  validate(caseIdParamsSchema, "params"),
  validate(updateCaseSchema),
  patchCase,
);

router.post(
  "/cases/:id/events",
  requireRole(ROLES.FRAUD_ANALYST),
  validate(caseIdParamsSchema, "params"),
  validate(addCaseEventSchema),
  postCaseEvent,
);

router.post(
  "/cases/:id/close",
  requireRole(ROLES.FRAUD_ANALYST),
  validate(caseIdParamsSchema, "params"),
  validate(closeCaseSchema),
  postCloseCase,
);

router.get("/stats", requireRole(ROLES.FRAUD_ANALYST, ROLES.ADMIN), getStats);

export default router;
