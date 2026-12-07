import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { getJournal, listAccounts, trialBalance } from "./ledger.controller.js";
import { journalLookupParamsSchema } from "./ledger.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN, ROLES.AUDITOR));

router.get("/accounts", listAccounts);

router.get("/trial-balance", trialBalance);

router.get(
  "/journals/:id",
  validate(journalLookupParamsSchema, "params"),
  getJournal,
);

export default router;
