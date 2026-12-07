import { z } from "zod";

const PHONE_REGEX = /^01[3-9][0-9]{8}$/;
const MONEY_STRING_REGEX = /^-?\d+(?:\.\d{1,2})?$/;

export function emptyToUndefined(value) {
  return value === "" ? undefined : value;
}

export function isValidCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export const phoneSchema = z
  .string()
  .trim()
  .regex(PHONE_REGEX, "Enter a valid Bangladeshi phone number.");

export const walletNoSchema = z
  .string()
  .trim()
  .min(3, "Wallet number is too short.")
  .max(20, "Wallet number is too long.");

export const moneyInputSchema = z
  .string({ message: "Amount must be provided as a decimal string." })
  .trim()
  .regex(
    MONEY_STRING_REGEX,
    "Amount must be a decimal string with up to two decimal places.",
  );

export const idempotencyKeySchema = z
  .string()
  .trim()
  .uuid("idempotencyKey must be a valid UUID.");

export const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, "Date must be a valid YYYY-MM-DD value.");

// bcrypt silently truncates inputs longer than 72 UTF-8 bytes.
export const passwordSchema = z
  .string()
  .min(8, "Password must contain at least 8 characters.")
  .refine(
    (value) => Buffer.byteLength(value, "utf8") <= 72,
    "Password must not exceed 72 UTF-8 bytes.",
  );

export function positiveIdSchema(label = "ID") {
  return z.coerce
    .number()
    .int(`${label} must be an integer.`)
    .positive(`${label} must be a positive integer.`);
}

export const optionalDateSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .refine(isValidCalendarDate, "Date must be a valid YYYY-MM-DD value.")
    .optional(),
);

export function optionalPositiveIntSchema(max) {
  const numberSchema = max
    ? z.coerce.number().int().min(1).max(max)
    : z.coerce.number().int().min(1);

  return z.preprocess(emptyToUndefined, numberSchema.optional());
}
