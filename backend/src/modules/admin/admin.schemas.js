import { z } from "zod";

import {
  HOLDER_TYPES,
  KYC_STATUSES,
  LIMIT_TYPES,
  ROLES,
  TXN_STATUSES,
  TXN_TYPES,
  USER_STATUSES,
  WALLET_STATUSES,
  WALLET_TYPES,
} from "../../lib/constants.js";
import { toPaisa } from "../../lib/money.js";
import {
  dateStringSchema,
  emptyToUndefined,
  idempotencyKeySchema,
  isValidCalendarDate,
  moneyInputSchema,
  optionalDateSchema,
  optionalPositiveIntSchema,
  passwordSchema,
  phoneSchema,
  positiveIdSchema,
  walletNoSchema,
} from "../../lib/validation.js";

const STAFF_ROLES = [ROLES.ADMIN, ROLES.FRAUD_ANALYST, ROLES.AUDITOR];
const COMMISSION_RATE_REGEX = /^\d+(?:\.\d{1,4})?$/;

const optionalNullableDateSchema = z.preprocess(
  (value) => (value === "" ? null : value),
  dateStringSchema.nullable().optional(),
);

const optionalNullableEmailSchema = z
  .preprocess(
    (value) => {
      if (value === null || value === undefined) return null;
      if (typeof value === "string" && value.trim() === "") return null;
      return typeof value === "string" ? value.trim().toLowerCase() : value;
    },
    z
      .string()
      .email("Enter a valid email address.")
      .max(120, "Email address must not exceed 120 characters.")
      .nullable(),
  )
  .optional();

function getDhakaToday() {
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

const dateOfBirthSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      isValidCalendarDate(value) &&
      value.slice(0, 4) >= "1000" &&
      value <= getDhakaToday(),
    "Enter a valid date of birth.",
  );

const commissionRateSchema = z
  .string({ message: "Commission rate must be a decimal string." })
  .trim()
  .regex(
    COMMISSION_RATE_REGEX,
    "Commission rate must be a decimal string with up to 4 decimal places.",
  )
  .refine((value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1;
  }, "Commission rate must be between 0 and 1.");

export const floatLoadSchema = z
  .object({
    agentWalletNo: walletNoSchema,
    amount: moneyInputSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();

export const adminWalletIdParamsSchema = z
  .object({
    id: positiveIdSchema("Wallet ID"),
  })
  .strict();

export const adminUserIdParamsSchema = z
  .object({
    id: positiveIdSchema("User ID"),
  })
  .strict();

export const adminHolderIdParamsSchema = z
  .object({
    id: positiveIdSchema("Holder ID"),
  })
  .strict();

export const adminAgentIdParamsSchema = z
  .object({
    id: positiveIdSchema("Agent holder ID"),
  })
  .strict();

export const adminWalletsQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(WALLET_STATUSES)).optional(),
    ),
    walletType: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(WALLET_TYPES)).optional(),
    ),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const updateWalletStatusSchema = z
  .object({
    status: z.enum(Object.values(WALLET_STATUSES)),
  })
  .strict();

export const addWalletLimitSchema = z
  .object({
    limitType: z.enum(Object.values(LIMIT_TYPES)),
    maxAmount: moneyInputSchema.refine(
      (value) => toPaisa(value) > 0,
      "maxAmount must be greater than zero.",
    ),
    effectiveFrom: dateStringSchema,
    effectiveTo: optionalNullableDateSchema,
  })
  .strict()
  .refine(
    (body) => !body.effectiveTo || body.effectiveTo > body.effectiveFrom,
    {
      message: "effectiveTo must be strictly after effectiveFrom.",
      path: ["effectiveTo"],
    },
  );

export const endWalletLimitSchema = z
  .object({
    limitType: z.enum(Object.values(LIMIT_TYPES)),
    effectiveFrom: dateStringSchema,
    effectiveTo: dateStringSchema.optional(),
  })
  .strict()
  .refine(
    (body) => !body.effectiveTo || body.effectiveTo > body.effectiveFrom,
    {
      message: "effectiveTo must be strictly after effectiveFrom.",
      path: ["effectiveTo"],
    },
  );

export const deleteWalletLimitParamsSchema = z
  .object({
    id: positiveIdSchema("Wallet ID"),
    type: z.enum(Object.values(LIMIT_TYPES)),
    from: dateStringSchema,
  })
  .strict();

const positiveLimitMoneySchema = moneyInputSchema.refine(
  (value) => toPaisa(value) > 0,
  "Limit amount must be greater than zero.",
);

export const globalLimitTierParamsSchema = z
  .object({
    kycStatus: z.enum(Object.values(KYC_STATUSES)),
  })
  .strict();

export const updateGlobalLimitsSchema = z
  .object({
    perTxn: positiveLimitMoneySchema,
    daily: positiveLimitMoneySchema,
    monthly: positiveLimitMoneySchema,
  })
  .strict()
  .refine((body) => toPaisa(body.perTxn) <= toPaisa(body.daily), {
    message: "Per-transaction limit cannot exceed daily limit.",
    path: ["perTxn"],
  })
  .refine((body) => toPaisa(body.daily) <= toPaisa(body.monthly), {
    message: "Daily limit cannot exceed monthly limit.",
    path: ["daily"],
  });

export const adminUsersQuerySchema = z
  .object({
    role: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(ROLES)).optional(),
    ),
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(USER_STATUSES)).optional(),
    ),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const createStaffUserSchema = z
  .object({
    phone: phoneSchema,
    email: optionalNullableEmailSchema,
    password: passwordSchema,
    roles: z
      .array(z.enum(STAFF_ROLES))
      .min(1, "Assign at least one staff role.")
      .transform((roles) => [...new Set(roles)]),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    status: z.enum(Object.values(USER_STATUSES)),
  })
  .strict();

export const replaceUserRolesSchema = z
  .object({
    roles: z
      .array(z.enum(Object.values(ROLES)))
      .min(1, "Assign at least one role.")
      .transform((roles) => [...new Set(roles)]),
  })
  .strict();

export const adminHoldersQuerySchema = z
  .object({
    kycStatus: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(KYC_STATUSES)).optional(),
    ),
    holderType: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(HOLDER_TYPES)).optional(),
    ),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const updateHolderKycSchema = z
  .object({
    kycStatus: z.enum(Object.values(KYC_STATUSES)),
  })
  .strict();

export const createAgentSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name is too short.")
      .max(100, "Full name is too long."),
    phone: phoneSchema,
    email: optionalNullableEmailSchema,
    dateOfBirth: dateOfBirthSchema,
    address: z
      .string()
      .trim()
      .min(2, "Address is too short.")
      .max(255, "Address is too long."),
    password: passwordSchema,
    agentCode: z
      .string()
      .trim()
      .min(3, "Agent code is too short.")
      .max(20, "Agent code is too long."),
    outletName: z
      .string()
      .trim()
      .min(2, "Outlet name is too short.")
      .max(100, "Outlet name is too long."),
    district: z
      .string()
      .trim()
      .min(2, "District is too short.")
      .max(50, "District is too long."),
    commissionRate: commissionRateSchema,
  })
  .strict();

export const updateAgentSchema = z
  .object({
    outletName: z
      .string()
      .trim()
      .min(2, "Outlet name is too short.")
      .max(100, "Outlet name is too long.")
      .optional(),
    district: z
      .string()
      .trim()
      .min(2, "District is too short.")
      .max(50, "District is too long.")
      .optional(),
    commissionRate: commissionRateSchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, {
    message: "Provide at least one agent profile field to update.",
  });

export const adminTransactionsQuerySchema = z
  .object({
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
  .refine(
    (query) => !query.from || !query.to || query.from <= query.to,
    {
      message: "The start date must be on or before the end date.",
      path: ["from"],
    },
  );

export const adminTransactionIdParamsSchema = z
  .object({
    id: positiveIdSchema("Transaction ID"),
  })
  .strict();

export const reverseTransactionSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "Reversal reason must be at least 5 characters.")
      .max(255, "Reversal reason must not exceed 255 characters."),
  })
  .strict();
