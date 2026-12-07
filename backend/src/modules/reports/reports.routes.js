import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { dailyVolume, feeRevenue } from "./reports.controller.js";
import { reportDateRangeQuerySchema } from "./reports.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN, ROLES.AUDITOR));

router.get(
  "/daily-volume",
  validate(reportDateRangeQuerySchema, "query"),
  dailyVolume,
);

router.get(
  "/fee-revenue",
  validate(reportDateRangeQuerySchema, "query"),
  feeRevenue,
);

export default router;
