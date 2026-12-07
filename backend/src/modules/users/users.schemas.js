import { z } from "zod";

import { passwordSchema } from "../../lib/validation.js";

export const updateMeSchema = z
  .object({
    address: z
      .string()
      .trim()
      .min(2, "Address is too short.")
      .max(255, "Address is too long.")
      .optional(),
    email: z
      .preprocess((value) => {
        if (value === null) return null;
        if (typeof value === "string" && value.trim() === "") return null;
        return typeof value === "string" ? value.trim().toLowerCase() : value;
      }, z.string().email("Enter a valid email address.").max(120, "Email address must not exceed 120 characters.").nullable())
      .optional(),
  })
  .strict()
  .refine((body) => body.address !== undefined || body.email !== undefined, {
    message: "Provide an address or email to update.",
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Current password is required.")
      .refine(
        (value) => Buffer.byteLength(value, "utf8") <= 72,
        "Password is too long.",
      ),
    newPassword: passwordSchema,
  })
  .strict()
  .refine((body) => body.currentPassword !== body.newPassword, {
    message: "New password must be different from your current password.",
    path: ["newPassword"],
  });
