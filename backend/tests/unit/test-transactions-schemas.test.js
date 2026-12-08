import test from "node:test";
import assert from "node:assert/strict";

import {
  listTransactionsQuerySchema,
  quoteQuerySchema,
  selfTransferSchema,
  sendMoneySchema,
  transactionIdParamsSchema,
} from "../../src/modules/transactions/transactions.schemas.js";

test("quoteQuerySchema accepts valid transaction types and decimal strings", () => {
  assert.deepEqual(
    quoteQuerySchema.parse({ type: "SEND_MONEY", amount: "1200.00" }),
    { type: "SEND_MONEY", amount: "1200.00" },
  );
  assert.deepEqual(
    quoteQuerySchema.parse({ type: "CASH_OUT", amount: "0.00" }),
    { type: "CASH_OUT", amount: "0.00" },
  );
  assert.deepEqual(
    quoteQuerySchema.parse({ type: "SELF_TRANSFER", amount: "500.00" }),
    { type: "SELF_TRANSFER", amount: "500.00" },
  );

  assert.equal(
    quoteQuerySchema.safeParse({ type: "BOGUS", amount: "100.00" }).success,
    false,
  );
  assert.equal(
    quoteQuerySchema.safeParse({ type: "SEND_MONEY", amount: "12.345" }).success,
    false,
  );
  assert.equal(
    quoteQuerySchema.safeParse({ type: "SEND_MONEY", amount: "abc" }).success,
    false,
  );
});

test("sendMoneySchema validates wallet IDs, recipient, amount, note, and UUID", () => {
  const validUuid = "7f9c2d10-1b4c-4c88-9b34-1234567890ab";

  assert.deepEqual(
    sendMoneySchema.parse({
      fromWalletId: "1",
      toWalletNo: " 01722222222 ",
      amount: "1200.00",
      note: "  ",
      idempotencyKey: validUuid,
    }),
    {
      fromWalletId: 1,
      toWalletNo: "01722222222",
      amount: "1200.00",
      note: null,
      idempotencyKey: validUuid,
    },
  );

  assert.equal(
    sendMoneySchema.safeParse({
      fromWalletId: 1,
      toWalletNo: "01722222222",
      amount: "100.00",
      idempotencyKey: "not-a-uuid",
    }).success,
    false,
  );

  assert.equal(
    sendMoneySchema.safeParse({
      fromWalletId: 1,
      toWalletNo: "01722222222",
      amount: "100.00",
      idempotencyKey: validUuid,
      extraField: true,
    }).success,
    false,
  );
});

test("listTransactionsQuerySchema validates filters, date ranges, and pagination", () => {
  assert.deepEqual(
    listTransactionsQuerySchema.parse({
      walletId: "",
      type: "",
      status: "COMPLETED",
      from: "2026-12-01",
      to: "2026-12-06",
      search: "TX-",
      page: "1",
      pageSize: "20",
    }),
    {
      walletId: undefined,
      type: undefined,
      status: "COMPLETED",
      from: "2026-12-01",
      to: "2026-12-06",
      search: "TX-",
      page: 1,
      pageSize: 20,
    },
  );

  assert.equal(
    listTransactionsQuerySchema.safeParse({
      from: "2026-12-10",
      to: "2026-12-01",
    }).success,
    false,
  );
  assert.equal(
    listTransactionsQuerySchema.safeParse({ status: "UNKNOWN" }).success,
    false,
  );
});

test("transactionIdParamsSchema validates positive integers", () => {
  assert.deepEqual(transactionIdParamsSchema.parse({ id: "3" }), { id: 3 });
  assert.equal(transactionIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(
    transactionIdParamsSchema.safeParse({ id: "abc" }).success,
    false,
  );
});

test("selfTransferSchema validates distinct wallet IDs, amount, note, and UUID", () => {
  const validUuid = "7f9c2d10-1b4c-4c88-9b34-1234567890ab";

  assert.deepEqual(
    selfTransferSchema.parse({
      fromWalletId: "1",
      toWalletId: "2",
      amount: "750.00",
      note: "  ",
      idempotencyKey: validUuid,
    }),
    {
      fromWalletId: 1,
      toWalletId: 2,
      amount: "750.00",
      note: null,
      idempotencyKey: validUuid,
    },
  );

  // Reject same source & destination wallet
  assert.equal(
    selfTransferSchema.safeParse({
      fromWalletId: 1,
      toWalletId: 1,
      amount: "100.00",
      idempotencyKey: validUuid,
    }).success,
    false,
  );

  assert.equal(
    selfTransferSchema.safeParse({
      fromWalletId: 1,
      toWalletId: 2,
      amount: "abc",
      idempotencyKey: validUuid,
    }).success,
    false,
  );

  assert.equal(
    selfTransferSchema.safeParse({
      fromWalletId: 1,
      toWalletId: 2,
      amount: "100.00",
      idempotencyKey: validUuid,
      extraField: true,
    }).success,
    false,
  );
});
