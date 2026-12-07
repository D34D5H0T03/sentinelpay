import test from "node:test";
import assert from "node:assert/strict";

import {
  agentTransactionsQuerySchema,
  cashFlowSchema,
  customerLookupQuerySchema,
} from "../../src/modules/agent/agent.schemas.js";

test("customerLookupQuerySchema validates Bangladeshi phone numbers", () => {
  assert.deepEqual(
    customerLookupQuerySchema.parse({ phone: " 01711111111 " }),
    { phone: "01711111111" },
  );
  assert.equal(
    customerLookupQuerySchema.safeParse({ phone: "01200000000" }).success,
    false,
  );
  assert.equal(
    customerLookupQuerySchema.safeParse({ phone: "01711111111", extra: 1 })
      .success,
    false,
  );
});

test("cashFlowSchema validates phone, amount string, UUID, and strict keys", () => {
  const validUuid = "7f9c2d10-1b4c-4c88-9b34-1234567890ab";

  assert.deepEqual(
    cashFlowSchema.parse({
      phone: "01711111111",
      amount: "5000.00",
      idempotencyKey: validUuid,
    }),
    {
      phone: "01711111111",
      amount: "5000.00",
      idempotencyKey: validUuid,
    },
  );

  assert.equal(
    cashFlowSchema.safeParse({
      phone: "01711111111",
      amount: "5000.00",
      idempotencyKey: "not-a-uuid",
    }).success,
    false,
  );
  assert.equal(
    cashFlowSchema.safeParse({
      phone: "01711111111",
      amount: 5000,
      idempotencyKey: validUuid,
    }).success,
    false,
  );
});

test("agentTransactionsQuerySchema filters agent types, dates, and pagination", () => {
  assert.deepEqual(
    agentTransactionsQuerySchema.parse({
      type: "CASH_IN",
      status: "COMPLETED",
      from: "2026-12-01",
      to: "2026-12-06",
      search: "AG-DHK",
      page: "1",
      pageSize: "10",
    }),
    {
      type: "CASH_IN",
      status: "COMPLETED",
      from: "2026-12-01",
      to: "2026-12-06",
      search: "AG-DHK",
      page: 1,
      pageSize: 10,
    },
  );

  // SEND_MONEY is not an agent float transaction type.
  assert.equal(
    agentTransactionsQuerySchema.safeParse({ type: "SEND_MONEY" }).success,
    false,
  );
  assert.equal(
    agentTransactionsQuerySchema.safeParse({
      from: "2026-12-10",
      to: "2026-12-01",
    }).success,
    false,
  );
});
