import { z } from "zod";

import {
  optionalDateSchema,
  optionalPositiveIntSchema,
  walletNoSchema,
} from "../../lib/validation.js";

export const walletIdParamsSchema = z
  .object({
    id: z.coerce
      .number()
      .int("Wallet ID must be an integer.")
      .positive("Wallet ID must be a positive integer."),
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
  .refine(
    (query) => !query.from || !query.to || query.from <= query.to,
    {
      message: "The start date must be on or before the end date.",
      path: ["from"],
    },
  );
