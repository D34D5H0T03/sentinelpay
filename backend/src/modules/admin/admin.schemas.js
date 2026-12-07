import { z } from "zod";

import {
  LIMIT_TYPES,
  WALLET_STATUSES,
  WALLET_TYPES,
} from "../../lib/constants.js";
import { toPaisa } from "../../lib/money.js";
import {
  dateStringSchema,
  emptyToUndefined,
  idempotencyKeySchema,
  moneyInputSchema,
  optionalPositiveIntSchema,
  positiveIdSchema,
  walletNoSchema,
} from "../../lib/validation.js";

const optionalNullableDateSchema = z.preprocess(
  (value) => (value === "" ? null : value),
  dateStringSchema.nullable().optional(),
);

export const floatLoadSchema = z
  .object({
    agentWalletNo: walletNoSchema,
    amount: moneyInputSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const adminWalletIdParamsSchema = z
  .object({
    id: positiveIdSchema("Wallet ID"),
  })
  .strict();

export const adminWalletsQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(WALLET_STATUSES)).optional(),
    ),
    walletType: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(WALLET_TYPES)).optional(),
    ),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const updateWalletStatusSchema = z
  .object({
    status: z.enum(Object.values(WALLET_STATUSES)),
  })
  .strict();

export const addWalletLimitSchema = z
  .object({
    limitType: z.enum(Object.values(LIMIT_TYPES)),
    maxAmount: moneyInputSchema.refine(
      (value) => toPaisa(value) > 0,
      "maxAmount must be greater than zero.",
    ),
    effectiveFrom: dateStringSchema,
    effectiveTo: optionalNullableDateSchema,
  })
  .strict()
  .refine(
    (body) => !body.effectiveTo || body.effectiveTo > body.effectiveFrom,
    {
      message: "effectiveTo must be strictly after effectiveFrom.",
      path: ["effectiveTo"],
    },
  );

export const endWalletLimitSchema = z
  .object({
    limitType: z.enum(Object.values(LIMIT_TYPES)),
    effectiveFrom: dateStringSchema,
    effectiveTo: dateStringSchema.optional(),
  })
  .strict()
  .refine(
    (body) => !body.effectiveTo || body.effectiveTo > body.effectiveFrom,
    {
      message: "effectiveTo must be strictly after effectiveFrom.",
      path: ["effectiveTo"],
    },
  );

export const deleteWalletLimitParamsSchema = z
  .object({
    id: positiveIdSchema("Wallet ID"),
    type: z.enum(Object.values(LIMIT_TYPES)),
    from: dateStringSchema,
  })
  .strict();
