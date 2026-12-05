import { z } from "zod";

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

const optionalDateSchema = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z
    .string()
    .refine(isValidCalendarDate, "Date must be a valid YYYY-MM-DD value.")
    .optional(),
);

const optionalPositiveIntSchema = (max) =>
  z.preprocess(
    (value) => (value === "" ? undefined : value),
    (max
      ? z.coerce.number().int().min(1).max(max)
      : z.coerce.number().int().min(1)
    ).optional(),
  );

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
    walletNo: z
      .string()
      .trim()
      .min(3, "Wallet number is too short.")
      .max(20, "Wallet number is too long."),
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
