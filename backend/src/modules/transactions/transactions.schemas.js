import { z } from "zod";

import { TXN_STATUSES, TXN_TYPES } from "../../lib/constants.js";
import {
  emptyToUndefined,
  idempotencyKeySchema,
  moneyInputSchema,
  optionalDateSchema,
  optionalPositiveIntSchema,
  walletNoSchema,
} from "../../lib/validation.js";

export const quoteQuerySchema = z
  .object({
    type: z.enum(Object.values(TXN_TYPES)),
    amount: moneyInputSchema,
  })
  .strict();

export const sendMoneySchema = z
  .object({
    fromWalletId: z.coerce
      .number()
      .int("Wallet ID must be an integer.")
      .positive("Wallet ID must be a positive integer."),
    toWalletNo: walletNoSchema,
    amount: moneyInputSchema,
    note: z
      .preprocess((value) => {
        if (value === undefined || value === null) return null;
        if (typeof value === "string" && value.trim() === "") return null;
        return value;
      }, z.string().trim().max(255, "Note must not exceed 255 characters.").nullable())
      .optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const selfTransferSchema = z
  .object({
    fromWalletId: z.coerce
      .number()
      .int("Wallet ID must be an integer.")
      .positive("Wallet ID must be a positive integer."),
    toWalletId: z.coerce
      .number()
      .int("Wallet ID must be an integer.")
      .positive("Wallet ID must be a positive integer."),
    amount: moneyInputSchema,
    note: z
      .preprocess((value) => {
        if (value === undefined || value === null) return null;
        if (typeof value === "string" && value.trim() === "") return null;
        return value;
      }, z.string().trim().max(255, "Note must not exceed 255 characters.").nullable())
      .optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict()
  .refine((body) => body.fromWalletId !== body.toWalletId, {
    message: "Source and destination wallets must be different.",
    path: ["toWalletId"],
  });

export const listTransactionsQuerySchema = z
  .object({
    walletId: optionalPositiveIntSchema(),
    type: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(TXN_TYPES)).optional(),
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
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The start date must be on or before the end date.",
    path: ["from"],
  });

export const transactionIdParamsSchema = z
  .object({
    id: z.coerce
      .number()
      .int("Transaction ID must be an integer.")
      .positive("Transaction ID must be a positive integer."),
  })
  .strict();
