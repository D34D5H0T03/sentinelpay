import { z } from "zod";

import { TXN_STATUSES, TXN_TYPES } from "../../lib/constants.js";
import {
  emptyToUndefined,
  idempotencyKeySchema,
  moneyInputSchema,
  optionalDateSchema,
  optionalPositiveIntSchema,
  phoneSchema,
} from "../../lib/validation.js";

const AGENT_TXN_TYPES = [
  TXN_TYPES.CASH_IN,
  TXN_TYPES.CASH_OUT,
  TXN_TYPES.FLOAT_LOAD,
  TXN_TYPES.REVERSAL,
];

export const customerLookupQuerySchema = z
  .object({
    phone: phoneSchema,
  })
  .strict();

export const cashFlowSchema = z
  .object({
    phone: phoneSchema,
    amount: moneyInputSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const agentTransactionsQuerySchema = z
  .object({
    type: z.preprocess(
      emptyToUndefined,
      z.enum(AGENT_TXN_TYPES).optional(),
    ),
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(TXN_STATUSES)).optional(),
    ),
    from: optionalDateSchema,
    to: optionalDateSchema,
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(40, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict()
  .refine(
    (query) => !query.from || !query.to || query.from <= query.to,
    {
      message: "The start date must be on or before the end date.",
      path: ["from"],
    },
  );
