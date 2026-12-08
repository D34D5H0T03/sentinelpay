import { z } from "zod";

import {
  LIMIT_TYPES,
  SUPPORT_REQUEST_STATUSES,
  SUPPORT_REQUEST_TYPES,
} from "../../lib/constants.js";
import { toPaisa } from "../../lib/money.js";
import {
  moneyInputSchema,
  optionalDateSchema,
  optionalPositiveIntSchema,
  positiveIdSchema,
} from "../../lib/validation.js";

function emptyToUndefined(value) {
  return value === "" ? undefined : value;
}

const positiveRequestAmountSchema = moneyInputSchema.refine(
  (value) => toPaisa(value) > 0,
  "Requested limit amount must be greater than zero.",
);

export const supportRequestIdParamsSchema = z
  .object({
    id: positiveIdSchema("Support request ID"),
  })
  .strict();

export const createSupportRequestSchema = z
  .object({
    requestType: z.enum(Object.values(SUPPORT_REQUEST_TYPES)),
    walletId: positiveIdSchema("Wallet ID").optional().nullable(),
    transactionId: positiveIdSchema("Transaction ID").optional().nullable(),
    limitType: z.enum(Object.values(LIMIT_TYPES)).optional().nullable(),
    requestedAmount: positiveRequestAmountSchema.optional().nullable(),
    reason: z
      .string({ message: "Reason must be a string." })
      .trim()
      .min(5, "Reason must be at least 5 characters.")
      .max(500, "Reason must not exceed 500 characters."),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasWallet = data.walletId !== undefined && data.walletId !== null;
    const hasTxn =
      data.transactionId !== undefined && data.transactionId !== null;
    const hasLimitFields =
      (data.limitType !== undefined && data.limitType !== null) ||
      (data.requestedAmount !== undefined && data.requestedAmount !== null);

    if (
      data.requestType !== SUPPORT_REQUEST_TYPES.LIMIT_INCREASE &&
      hasLimitFields
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "limitType and requestedAmount are only allowed for LIMIT_INCREASE requests.",
        path: ["limitType"],
      });
    }

    switch (data.requestType) {
      case SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL:
        if (!hasTxn) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Transaction ID is required for reversal requests.",
            path: ["transactionId"],
          });
        }
        if (hasWallet) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "walletId is not applicable for reversal requests.",
            path: ["walletId"],
          });
        }
        break;

      case SUPPORT_REQUEST_TYPES.FRAUD_CHECK:
        if (!hasTxn && !hasWallet) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "Provide a transactionId or walletId for fraud check requests.",
            path: ["transactionId"],
          });
        }
        break;

      case SUPPORT_REQUEST_TYPES.KYC_REVIEW:
        if (hasWallet || hasTxn) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "walletId and transactionId are not applicable for KYC review requests.",
            path: ["requestType"],
          });
        }
        break;

      case SUPPORT_REQUEST_TYPES.LIMIT_INCREASE:
        if (!hasWallet) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Wallet ID is required for limit increase requests.",
            path: ["walletId"],
          });
        }
        if (!data.limitType) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Limit type is required for limit increase requests.",
            path: ["limitType"],
          });
        }
        if (!data.requestedAmount) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "Requested amount is required for limit increase requests.",
            path: ["requestedAmount"],
          });
        }
        if (hasTxn) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "transactionId is not applicable for limit increase requests.",
            path: ["transactionId"],
          });
        }
        break;

      case SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE:
        if (!hasWallet) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Wallet ID is required for wallet unfreeze requests.",
            path: ["walletId"],
          });
        }
        if (hasTxn) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              "transactionId is not applicable for wallet unfreeze requests.",
            path: ["transactionId"],
          });
        }
        break;

      default:
        break;
    }
  });

export const listSupportRequestsQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(SUPPORT_REQUEST_STATUSES)).optional(),
    ),
    requestType: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(SUPPORT_REQUEST_TYPES)).optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const supportQueueQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(SUPPORT_REQUEST_STATUSES)).optional(),
    ),
    requestType: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(SUPPORT_REQUEST_TYPES)).optional(),
    ),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const resolveSupportRequestSchema = z
  .object({
    decision: z.enum([
      SUPPORT_REQUEST_STATUSES.APPROVED,
      SUPPORT_REQUEST_STATUSES.REJECTED,
    ]),
    resolutionNote: z
      .string({ message: "Resolution note must be a string." })
      .trim()
      .min(5, "Resolution note must be at least 5 characters.")
      .max(500, "Resolution note must not exceed 500 characters."),
    executeAction: z.boolean().optional().default(true),
    effectiveTo: optionalDateSchema.nullable().optional(),
  })
  .strict();
