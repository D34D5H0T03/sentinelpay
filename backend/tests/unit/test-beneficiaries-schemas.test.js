import test from "node:test";
import assert from "node:assert/strict";

import {
  beneficiaryIdParamsSchema,
  createBeneficiarySchema,
  updateBeneficiarySchema,
} from "../../src/modules/beneficiaries/beneficiaries.schemas.js";

test("beneficiaryIdParamsSchema validates positive integers", () => {
  assert.deepEqual(beneficiaryIdParamsSchema.parse({ id: "12" }), { id: 12 });
  assert.equal(beneficiaryIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(
    beneficiaryIdParamsSchema.safeParse({ id: "abc" }).success,
    false,
  );
});

test("createBeneficiarySchema trims nickname and walletNo and enforces strict keys", () => {
  assert.deepEqual(
    createBeneficiarySchema.parse({
      nickname: "  Mom  ",
      walletNo: " 01722222222 ",
    }),
    { nickname: "Mom", walletNo: "01722222222" },
  );

  assert.equal(
    createBeneficiarySchema.safeParse({
      nickname: "   ",
      walletNo: "01722222222",
    }).success,
    false,
  );
  assert.equal(
    createBeneficiarySchema.safeParse({
      nickname: "a".repeat(51),
      walletNo: "01722222222",
    }).success,
    false,
  );
  assert.equal(
    createBeneficiarySchema.safeParse({
      nickname: "Mom",
      walletNo: "01722222222",
      extra: 1,
    }).success,
    false,
  );
});

test("updateBeneficiarySchema validates nickname bounds and strict keys", () => {
  assert.deepEqual(updateBeneficiarySchema.parse({ nickname: " Sister " }), {
    nickname: "Sister",
  });
  assert.equal(updateBeneficiarySchema.safeParse({ nickname: "" }).success, false);
  assert.equal(
    updateBeneficiarySchema.safeParse({ nickname: "Sister", walletNo: "017" })
      .success,
    false,
  );
});
