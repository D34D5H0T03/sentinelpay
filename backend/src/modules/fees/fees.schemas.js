import { z } from "zod";

import { TXN_TYPES } from "../../lib/constants.js";
import { toPaisa } from "../../lib/money.js";
import {
  isValidCalendarDate,
  moneyInputSchema,
  positiveIdSchema,
} from "../../lib/validation.js";

const FEE_PERCENT_REGEX = /^\d+(?:\.\d{1,5})?$/;
const FEEABLE_TXN_TYPES = [
  TXN_TYPES.SEND_MONEY,
  TXN_TYPES.CASH_IN,
  TXN_TYPES.CASH_OUT,
  TXN_TYPES.FLOAT_LOAD,
];

const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, "Date must be a valid YYYY-MM-DD value.");

const optionalNullableDateSchema = z.preprocess(
  (value) => (value === "" ? null : value),
  dateStringSchema.nullable().optional(),
);

const feePercentSchema = z
  .string({ message: "Fee percent must be provided as a decimal string." })
  .trim()
  .regex(
    FEE_PERCENT_REGEX,
    "Fee percent must be a decimal string with up to 5 decimal places.",
  )
  .refine((value) => {
    const num = Number(value);
    return Number.isFinite(num) && num >= 0 && num <= 1;
  }, "Fee percent must be between 0 and 1 (e.g. 0.01850 for 1.85%).");

const nonNegativeMoneySchema = moneyInputSchema.refine(
  (value) => toPaisa(value) >= 0,
  "Amount must be zero or greater.",
);

export const feeRuleIdParamsSchema = z
  .object({
    id: positiveIdSchema("Fee rule ID"),
  })
  .strict();

export const createFeeRuleSchema = z
  .object({
    typeCode: z.enum(FEEABLE_TXN_TYPES),
    minAmount: nonNegativeMoneySchema,
    maxAmount: nonNegativeMoneySchema,
    feeFlat: nonNegativeMoneySchema,
    feePercent: feePercentSchema,
    effectiveFrom: dateStringSchema,
    effectiveTo: optionalNullableDateSchema,
  })
  .strict()
  .refine(
    (body) => toPaisa(body.maxAmount) >= toPaisa(body.minAmount),
    {
      message: "maxAmount must be greater than or equal to minAmount.",
      path: ["maxAmount"],
    },
  )
  .refine(
    (body) => !body.effectiveTo || body.effectiveTo > body.effectiveFrom,
    {
      message: "effectiveTo must be strictly after effectiveFrom.",
      path: ["effectiveTo"],
    },
  );

export const updateFeeRuleSchema = z
  .object({
    typeCode: z.enum(FEEABLE_TXN_TYPES).optional(),
    minAmount: nonNegativeMoneySchema.optional(),
    maxAmount: nonNegativeMoneySchema.optional(),
    feeFlat: nonNegativeMoneySchema.optional(),
    feePercent: feePercentSchema.optional(),
    effectiveFrom: dateStringSchema.optional(),
    effectiveTo: optionalNullableDateSchema,
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one field to update.",
  });
