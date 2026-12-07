import { z } from "zod";

import {
  optionalDateSchema,
  optionalPositiveIntSchema,
  positiveIdSchema,
  walletNoSchema,
} from "../../lib/validation.js";

const walletLabelSchema = z
  .string()
  .trim()
  .min(1, "Wallet label is required.")
  .max(50, "Wallet label must not exceed 50 characters.");

export const walletIdParamsSchema = z
  .object({
    id: positiveIdSchema("Wallet ID"),
  })
  .strict();

export const lookupWalletQuerySchema = z
  .object({
    walletNo: walletNoSchema,
  })
  .strict();

export const walletStatementQuerySchema = z
  .object({
    from: optionalDateSchema,
    to: optionalDateSchema,
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The start date must be on or before the end date.",
    path: ["from"],
  });

export const openWalletSchema = z
  .object({
    label: walletLabelSchema,
  })
  .strict();

export const renameWalletSchema = z
  .object({
    label: walletLabelSchema,
  })
  .strict();
