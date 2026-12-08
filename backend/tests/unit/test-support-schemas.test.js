import test from "node:test";
import assert from "node:assert/strict";

import {
  createSupportRequestSchema,
  listSupportRequestsQuerySchema,
  resolveSupportRequestSchema,
  supportQueueQuerySchema,
  supportRequestIdParamsSchema,
} from "../../src/modules/support/support.schemas.js";

test("supportRequestIdParamsSchema validates positive integers", () => {
  assert.deepEqual(supportRequestIdParamsSchema.parse({ id: "9" }), { id: 9 });
  assert.equal(supportRequestIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(supportRequestIdParamsSchema.safeParse({ id: "abc" }).success, false);
});

test("createSupportRequestSchema enforces type-specific required and forbidden fields", () => {
  assert.deepEqual(
    createSupportRequestSchema.parse({
      requestType: "TRANSACTION_REVERSAL",
      transactionId: "12",
      reason: "  Sent money to wrong wallet by mistake.  ",
    }),
    {
      requestType: "TRANSACTION_REVERSAL",
      transactionId: 12,
      reason: "Sent money to wrong wallet by mistake.",
    },
  );

  // Missing transactionId for reversal
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "TRANSACTION_REVERSAL",
      reason: "Please reverse this transfer",
    }).success,
    false,
  );

  // FRAUD_CHECK accepts either transactionId or walletId
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "FRAUD_CHECK",
      walletId: 4,
      reason: "Unauthorized activity suspected",
    }).success,
    true,
  );
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "FRAUD_CHECK",
      reason: "Missing both wallet and txn ID",
    }).success,
    false,
  );

  // KYC_REVIEW rejects walletId or transactionId
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "KYC_REVIEW",
      reason: "Submitted NID details for verification",
    }).success,
    true,
  );
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "KYC_REVIEW",
      walletId: 1,
      reason: "Wallet ID should not be provided",
    }).success,
    false,
  );

  // LIMIT_INCREASE requires walletId, limitType, and positive requestedAmount
  assert.deepEqual(
    createSupportRequestSchema.parse({
      requestType: "LIMIT_INCREASE",
      walletId: 2,
      limitType: "DAILY",
      requestedAmount: "80000.00",
      reason: "Monthly supplier disbursements need higher daily cap",
    }),
    {
      requestType: "LIMIT_INCREASE",
      walletId: 2,
      limitType: "DAILY",
      requestedAmount: "80000.00",
      reason: "Monthly supplier disbursements need higher daily cap",
    },
  );
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "LIMIT_INCREASE",
      walletId: 2,
      limitType: "DAILY",
      requestedAmount: "0.00",
      reason: "Zero amount must fail",
    }).success,
    false,
  );

  // WALLET_UNFREEZE requires walletId
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "WALLET_UNFREEZE",
      walletId: 3,
      reason: "Verified my identity, please restore wallet",
    }).success,
    true,
  );
  assert.equal(
    createSupportRequestSchema.safeParse({
      requestType: "WALLET_UNFREEZE",
      reason: "Missing walletId",
    }).success,
    false,
  );
});

test("listSupportRequestsQuerySchema, supportQueueQuerySchema, and resolveSupportRequestSchema validate filters and decisions", () => {
  assert.deepEqual(
    listSupportRequestsQuerySchema.parse({
      status: "",
      requestType: "FRAUD_CHECK",
      page: "2",
      pageSize: "20",
    }),
    {
      status: undefined,
      requestType: "FRAUD_CHECK",
      page: 2,
      pageSize: 20,
    },
  );

  assert.deepEqual(
    supportQueueQuerySchema.parse({
      status: "OPEN",
      search: " SR-2026 ",
    }),
    {
      status: "OPEN",
      search: "SR-2026",
    },
  );

  assert.deepEqual(
    resolveSupportRequestSchema.parse({
      decision: "APPROVED",
      resolutionNote: "Verified and approved request",
      effectiveTo: "",
    }),
    {
      decision: "APPROVED",
      resolutionNote: "Verified and approved request",
      executeAction: true,
      effectiveTo: undefined,
    },
  );

  assert.equal(
    resolveSupportRequestSchema.safeParse({
      decision: "CANCELLED",
      resolutionNote: "Staff cannot use CANCELLED decision",
    }).success,
    false,
  );
  assert.equal(
    resolveSupportRequestSchema.safeParse({
      decision: "REJECTED",
      resolutionNote: "no",
    }).success,
    false,
  );
});
