import { z } from "zod";

import { RISK_SEVERITIES } from "../../lib/constants.js";
import { positiveIdSchema } from "../../lib/validation.js";

const paramNameSchema = z
  .string()
  .trim()
  .min(1, "Parameter name is required.")
  .max(40, "Parameter name must not exceed 40 characters.")
  .regex(/^[a-z][a-z0-9_]*$/, "Parameter name must use lowercase snake_case.");

const paramValueSchema = z
  .union([z.string(), z.number()])
  .transform((value) => String(value).trim())
  .refine(
    (value) => value.length > 0 && value.length <= 100,
    "Parameter value must be 1 to 100 characters.",
  )
  .refine((value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0;
  }, "Parameter value must be a positive number.");

export const riskRuleIdParamsSchema = z
  .object({
    id: positiveIdSchema("Risk rule ID"),
  })
  .strict();

export const updateRiskRuleSchema = z
  .object({
    isActive: z.boolean().optional(),
    severity: z.enum(Object.values(RISK_SEVERITIES)).optional(),
  })
  .strict()
  .refine(
    (body) => body.isActive !== undefined || body.severity !== undefined,
    {
      message: "Provide isActive or severity to update.",
    },
  );

export const replaceRiskParamsSchema = z
  .object({
    params: z
      .record(paramNameSchema, paramValueSchema)
      .refine((map) => Object.keys(map).length > 0, {
        message: "Provide at least one parameter.",
      })
      .refine(
        (map) =>
          Object.entries(map).every(([key, value]) => {
            if (!key.endsWith("_fraction")) {
              return true;
            }
            const parsed = Number(value);
            return parsed > 0 && parsed <= 1;
          }),
        {
          message: "Fraction parameters must be greater than 0 and at most 1.",
        },
      ),
  })
  .strict();
