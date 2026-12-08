import test from "node:test";
import assert from "node:assert/strict";

import {
  createFeeRuleSchema,
  feeRuleIdParamsSchema,
  updateFeeRuleSchema,
} from "../../src/modules/fees/fees.schemas.js";
import {
  replaceRiskParamsSchema,
  riskRuleIdParamsSchema,
  updateRiskRuleSchema,
} from "../../src/modules/risk-rules/risk-rules.schemas.js";

test("fee rule schemas validate brackets, dates, feePercent, and strict keys", () => {
  assert.deepEqual(feeRuleIdParamsSchema.parse({ id: "2" }), { id: 2 });
  assert.equal(feeRuleIdParamsSchema.safeParse({ id: "0" }).success, false);

  assert.deepEqual(
    createFeeRuleSchema.parse({
      typeCode: "SEND_MONEY",
      minAmount: "25000.01",
      maxAmount: "50000.00",
      feeFlat: "10.00",
      feePercent: "0.00500",
      effectiveFrom: "2026-07-01",
      effectiveTo: "",
    }),
    {
      typeCode: "SEND_MONEY",
      minAmount: "25000.01",
      maxAmount: "50000.00",
      feeFlat: "10.00",
      feePercent: "0.00500",
      effectiveFrom: "2026-07-01",
      effectiveTo: null,
    },
  );

  // maxAmount < minAmount rejected
  assert.equal(
    createFeeRuleSchema.safeParse({
      typeCode: "SEND_MONEY",
      minAmount: "500.00",
      maxAmount: "100.00",
      feeFlat: "5.00",
      feePercent: "0.00000",
      effectiveFrom: "2026-07-01",
    }).success,
    false,
  );

  // effectiveTo <= effectiveFrom rejected
  assert.equal(
    createFeeRuleSchema.safeParse({
      typeCode: "SEND_MONEY",
      minAmount: "1.00",
      maxAmount: "100.00",
      feeFlat: "5.00",
      feePercent: "0.00000",
      effectiveFrom: "2026-07-01",
      effectiveTo: "2026-07-01",
    }).success,
    false,
  );

  // feePercent > 1 rejected
  assert.equal(
    createFeeRuleSchema.safeParse({
      typeCode: "SEND_MONEY",
      minAmount: "1.00",
      maxAmount: "100.00",
      feeFlat: "5.00",
      feePercent: "1.50000",
      effectiveFrom: "2026-07-01",
    }).success,
    false,
  );

  assert.equal(updateFeeRuleSchema.safeParse({}).success, false);
  assert.deepEqual(updateFeeRuleSchema.parse({ feeFlat: "7.50" }), {
    feeFlat: "7.50",
  });

  // SELF_TRANSFER and REVERSAL must never accept fee rules
  assert.equal(
    createFeeRuleSchema.safeParse({
      typeCode: "SELF_TRANSFER",
      minAmount: "1.00",
      maxAmount: "100.00",
      feeFlat: "5.00",
      feePercent: "0.00000",
      effectiveFrom: "2026-07-01",
    }).success,
    false,
  );
  assert.equal(
    updateFeeRuleSchema.safeParse({ typeCode: "REVERSAL" }).success,
    false,
  );
});

test("risk rule schemas validate severity, active flag, and parameter maps", () => {
  assert.deepEqual(riskRuleIdParamsSchema.parse({ id: "1" }), { id: 1 });
  assert.equal(riskRuleIdParamsSchema.safeParse({ id: "-1" }).success, false);

  assert.equal(updateRiskRuleSchema.safeParse({}).success, false);
  assert.deepEqual(
    updateRiskRuleSchema.parse({ isActive: false, severity: "HIGH" }),
    { isActive: false, severity: "HIGH" },
  );

  assert.deepEqual(
    replaceRiskParamsSchema.parse({
      params: { window_minutes: 15, limit_fraction: "0.85" },
    }),
    {
      params: { window_minutes: "15", limit_fraction: "0.85" },
    },
  );

  assert.equal(replaceRiskParamsSchema.safeParse({ params: {} }).success, false);
  assert.equal(
    replaceRiskParamsSchema.safeParse({ params: { window_minutes: "0" } })
      .success,
    false,
  );
  assert.equal(
    replaceRiskParamsSchema.safeParse({ params: { limit_fraction: "1.2" } })
      .success,
    false,
  );
});
