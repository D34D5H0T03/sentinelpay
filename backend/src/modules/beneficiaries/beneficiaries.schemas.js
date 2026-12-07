import { z } from "zod";

import { positiveIdSchema, walletNoSchema } from "../../lib/validation.js";

const nicknameSchema = z
  .string()
  .trim()
  .min(1, "Nickname is required.")
  .max(50, "Nickname must not exceed 50 characters.");

export const beneficiaryIdParamsSchema = z
  .object({
    id: positiveIdSchema("Beneficiary ID"),
  })
  .strict();

export const createBeneficiarySchema = z
  .object({
    nickname: nicknameSchema,
    walletNo: walletNoSchema,
  })
  .strict();

export const updateBeneficiarySchema = z
  .object({
    nickname: nicknameSchema,
  })
  .strict();
