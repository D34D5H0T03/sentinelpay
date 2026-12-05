import { z } from "zod";

import { TXN_STATUSES, TXN_TYPES } from "../../lib/constants.js";

const MONEY_STRING_REGEX = /^-?\d+(?:\.\d{1,2})?$/;

function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

const emptyToUndefined = (value) => (value === "" ? undefined : value);

const optionalDateSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .refine(isValidCalendarDate, "Date must be a valid YYYY-MM-DD value.")
    .optional(),
);

const optionalPositiveIntSchema = (max) =>
  z.preprocess(
    emptyToUndefined,
    (max
      ? z.coerce.number().int().min(1).max(max)
      : z.coerce.number().int().min(1)
    ).optional(),
  );

const moneyInputSchema = z
  .string({ message: "Amount must be provided as a decimal string." })
  .trim()
  .regex(
    MONEY_STRING_REGEX,
    "Amount must be a decimal string with up to two decimal places.",
  );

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
    toWalletNo: z
      .string()
      .trim()
      .min(3, "Recipient wallet number is too short.")
      .max(20, "Recipient wallet number is too long."),
    amount: moneyInputSchema,
    note: z
      .preprocess((value) => {
        if (value === undefined || value === null) return null;
        if (typeof value === "string" && value.trim() === "") return null;
        return value;
      }, z.string().trim().max(255, "Note must not exceed 255 characters.").nullable())
      .optional(),
    idempotencyKey: z
      .string()
      .trim()
      .uuid("idempotencyKey must be a valid UUID."),
  })
  .strict();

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
