import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { getById, list, quote, selfTransfer, send } from "./transactions.controller.js";
import {
  listTransactionsQuerySchema,
  quoteQuerySchema,
  selfTransferSchema,
  sendMoneySchema,
  transactionIdParamsSchema,
} from "./transactions.schemas.js";

const router = Router();

router.use(authenticate);

// Fee preview must sit before /:id so "quote" is not parsed as an ID.
router.get("/quote", validate(quoteQuerySchema, "query"), quote);

// Customer-initiated wallet-to-wallet transfer.
router.post(
  "/send",
  requireRole(ROLES.CUSTOMER),
  validate(sendMoneySchema),
  send,
);

// Fee-free transfer between two wallets owned by the same customer.
router.post(
  "/self-transfer",
  requireRole(ROLES.CUSTOMER),
  validate(selfTransferSchema),
  selfTransfer,
);

// Customer's own transaction history (including FAILED attempts).
router.get(
  "/",
  requireRole(ROLES.CUSTOMER),
  validate(listTransactionsQuerySchema, "query"),
  list,
);

// Transaction receipt and status history (party, admin, auditor, or analyst on flagged wallet).
router.get(
  "/:id",
  requireRole(
    ROLES.CUSTOMER,
    ROLES.AGENT,
    ROLES.ADMIN,
    ROLES.AUDITOR,
    ROLES.FRAUD_ANALYST,
  ),
  validate(transactionIdParamsSchema, "params"),
  getById,
);

export default router;
