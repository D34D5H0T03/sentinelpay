import { z } from "zod";

import { passwordSchema, phoneSchema } from "../../lib/validation.js";

function getDhakaDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

// checks yyyy-mm-dd format validity
function isValidDateOfBirth(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return false;
  }

  // MySQL DATE should be a valid date, not a future date.
  return value.slice(0, 4) >= "1000" && value <= getDhakaDate();
}

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name is too short.")
      .max(100, "Full name is too long."),

    phone: phoneSchema,

    dateOfBirth: z
      .string()
      .refine(isValidDateOfBirth, "Enter a valid date of birth."),

    address: z
      .string()
      .trim()
      .min(2, "Address is too short.")
      .max(255, "Address is too long."),

    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    phone: phoneSchema,

    // Don't enforce the registration minimum here.
    // Existing passwords need to remain verifiable.
    password: z
      .string()
      .min(1, "Password is required.")
      .refine(
        (value) => Buffer.byteLength(value, "utf8") <= 72,
        "Password is too long.",
      ),
  })
  .strict();
