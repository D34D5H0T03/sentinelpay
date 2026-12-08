import test from "node:test";
import assert from "node:assert/strict";

import {
  addWalletLimitSchema,
  adminWalletIdParamsSchema,
  adminWalletsQuerySchema,
  deleteWalletLimitParamsSchema,
  endWalletLimitSchema,
  floatLoadSchema,
  globalLimitTierParamsSchema,
  updateGlobalLimitsSchema,
  updateWalletStatusSchema,
} from "../../src/modules/admin/admin.schemas.js";

test("floatLoadSchema validates agentWalletNo, decimal amount, UUID, and strict keys", () => {
  const validUuid = "7f9c2d10-1b4c-4c88-9b34-1234567890ab";

  assert.deepEqual(
    floatLoadSchema.parse({
      agentWalletNo: " AG-DHK-001 ",
      amount: "100000.00",
      idempotencyKey: validUuid,
    }),
    {
      agentWalletNo: "AG-DHK-001",
      amount: "100000.00",
      idempotencyKey: validUuid,
    },
  );

  assert.equal(
    floatLoadSchema.safeParse({
      agentWalletNo: "AG",
      amount: "100000.00",
      idempotencyKey: validUuid,
    }).success,
    false,
  );
  assert.equal(
    floatLoadSchema.safeParse({
      agentWalletNo: "AG-DHK-001",
      amount: 100000,
      idempotencyKey: validUuid,
    }).success,
    false,
  );
  assert.equal(
    floatLoadSchema.safeParse({
      agentWalletNo: "AG-DHK-001",
      amount: "100000.00",
      idempotencyKey: "not-a-uuid",
    }).success,
    false,
  );
  assert.equal(
    floatLoadSchema.safeParse({
      agentWalletNo: "AG-DHK-001",
      amount: "100000.00",
      idempotencyKey: validUuid,
      extra: true,
    }).success,
    false,
  );
});

test("admin wallet and limit schemas validate params, filters, and date constraints", () => {
  assert.deepEqual(adminWalletIdParamsSchema.parse({ id: "5" }), { id: 5 });
  assert.equal(adminWalletIdParamsSchema.safeParse({ id: "0" }).success, false);

  assert.deepEqual(
    adminWalletsQuerySchema.parse({
      status: "ACTIVE",
      walletType: "PERSONAL",
      search: "017",
      page: "1",
      pageSize: "20",
    }),
    {
      status: "ACTIVE",
      walletType: "PERSONAL",
      search: "017",
      page: 1,
      pageSize: 20,
    },
  );

  assert.deepEqual(updateWalletStatusSchema.parse({ status: "FROZEN" }), {
    status: "FROZEN",
  });
  assert.equal(
    updateWalletStatusSchema.safeParse({ status: "DELETED" }).success,
    false,
  );

  assert.deepEqual(
    addWalletLimitSchema.parse({
      limitType: "DAILY",
      maxAmount: "60000.00",
      effectiveFrom: "2027-01-01",
      effectiveTo: "",
    }),
    {
      limitType: "DAILY",
      maxAmount: "60000.00",
      effectiveFrom: "2027-01-01",
      effectiveTo: null,
    },
  );

  assert.equal(
    addWalletLimitSchema.safeParse({
      limitType: "DAILY",
      maxAmount: "0.00",
      effectiveFrom: "2027-01-01",
    }).success,
    false,
  );
  assert.equal(
    addWalletLimitSchema.safeParse({
      limitType: "DAILY",
      maxAmount: "60000.00",
      effectiveFrom: "2027-01-10",
      effectiveTo: "2027-01-10",
    }).success,
    false,
  );

  assert.deepEqual(
    endWalletLimitSchema.parse({
      limitType: "DAILY",
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-12-31",
    }),
    {
      limitType: "DAILY",
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-12-31",
    },
  );

  assert.deepEqual(
    deleteWalletLimitParamsSchema.parse({
      id: "3",
      type: "PER_TXN",
      from: "2027-05-01",
    }),
    {
      id: 3,
      type: "PER_TXN",
      from: "2027-05-01",
    },
  );
});

test("globalLimitTierParamsSchema and updateGlobalLimitsSchema enforce valid KYC tiers and limit ordering", () => {
  for (const kycStatus of ["UNVERIFIED", "VERIFIED", "REJECTED"]) {
    assert.deepEqual(globalLimitTierParamsSchema.parse({ kycStatus }), {
      kycStatus,
    });
  }
  assert.equal(
    globalLimitTierParamsSchema.safeParse({ kycStatus: "UNKNOWN" }).success,
    false,
  );

  assert.deepEqual(
    updateGlobalLimitsSchema.parse({
      perTxn: "5000.00",
      daily: "10000.00",
      monthly: "30000.00",
    }),
    {
      perTxn: "5000.00",
      daily: "10000.00",
      monthly: "30000.00",
    },
  );

  assert.equal(
    updateGlobalLimitsSchema.safeParse({
      perTxn: "0.00",
      daily: "10000.00",
      monthly: "30000.00",
    }).success,
    false,
  );
  assert.equal(
    updateGlobalLimitsSchema.safeParse({
      perTxn: "15000.00",
      daily: "10000.00",
      monthly: "30000.00",
    }).success,
    false,
  );
  assert.equal(
    updateGlobalLimitsSchema.safeParse({
      perTxn: "5000.00",
      daily: "40000.00",
      monthly: "30000.00",
    }).success,
    false,
  );
});
