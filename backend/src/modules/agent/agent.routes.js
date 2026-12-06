import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  dashboard,
  listTransactions,
  lookupCustomer,
  postCashIn,
  postCashOut,
} from "./agent.controller.js";
import {
  agentTransactionsQuerySchema,
  cashFlowSchema,
  customerLookupQuerySchema,
} from "./agent.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.AGENT));

router.get("/dashboard", dashboard);

router.get(
  "/customers/lookup",
  validate(customerLookupQuerySchema, "query"),
  lookupCustomer,
);

router.post("/cash-in", validate(cashFlowSchema), postCashIn);

router.post("/cash-out", validate(cashFlowSchema), postCashOut);

router.get(
  "/transactions",
  validate(agentTransactionsQuerySchema, "query"),
  listTransactions,
);

export default router;
