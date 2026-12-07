import test from "node:test";
import assert from "node:assert/strict";

import { floatLoadSchema } from "../../src/modules/admin/admin.schemas.js";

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
