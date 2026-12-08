import test from "node:test";
import assert from "node:assert/strict";

import {
  lookupWalletQuerySchema,
  openWalletSchema,
  renameWalletSchema,
  selfLimitTypeParamsSchema,
  selfWalletLimitsSchema,
  walletIdParamsSchema,
  walletStatementQuerySchema,
} from "../../src/modules/wallets/wallets.schemas.js";

test("walletIdParamsSchema accepts positive integers and rejects invalid IDs", () => {
  assert.deepEqual(walletIdParamsSchema.parse({ id: "4" }), { id: 4 });
  assert.equal(walletIdParamsSchema.safeParse({ id: "abc" }).success, false);
  assert.equal(walletIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(walletIdParamsSchema.safeParse({ id: "-3" }).success, false);
  assert.equal(walletIdParamsSchema.safeParse({ id: "1.5" }).success, false);
});

test("lookupWalletQuerySchema trims walletNo and enforces bounds and strict keys", () => {
  assert.deepEqual(lookupWalletQuerySchema.parse({ walletNo: " 01722222222 " }), {
    walletNo: "01722222222",
  });
  assert.equal(lookupWalletQuerySchema.safeParse({ walletNo: "12" }).success, false);
  assert.equal(
    lookupWalletQuerySchema.safeParse({ walletNo: "01722222222", extra: "1" }).success,
    false,
  );
});

test("walletStatementQuerySchema validates dates, ranges, and pagination bounds", () => {
  assert.deepEqual(
    walletStatementQuerySchema.parse({
      from: "",
      to: "",
      page: "2",
      pageSize: "25",
    }),
    { from: undefined, to: undefined, page: 2, pageSize: 25 },
  );

  assert.deepEqual(
    walletStatementQuerySchema.parse({
      from: "2026-12-01",
      to: "2026-12-01",
    }),
    { from: "2026-12-01", to: "2026-12-01" },
  );

  assert.equal(
    walletStatementQuerySchema.safeParse({
      from: "2026-12-10",
      to: "2026-12-01",
    }).success,
    false,
  );
  assert.equal(
    walletStatementQuerySchema.safeParse({ from: "2026-02-30" }).success,
    false,
  );
  assert.equal(
    walletStatementQuerySchema.safeParse({ page: "0" }).success,
    false,
  );
  assert.equal(
    walletStatementQuerySchema.safeParse({ pageSize: "101" }).success,
    false,
  );
});

test("openWalletSchema and renameWalletSchema validate labels and strict keys", () => {
  assert.deepEqual(openWalletSchema.parse({ label: "  Savings  " }), {
    label: "Savings",
  });
  assert.deepEqual(renameWalletSchema.parse({ label: " Travel Fund " }), {
    label: "Travel Fund",
  });
  assert.equal(openWalletSchema.safeParse({ label: "   " }).success, false);
  assert.equal(
    renameWalletSchema.safeParse({ label: "a".repeat(51) }).success,
    false,
  );
  assert.equal(
    openWalletSchema.safeParse({ label: "Savings", extra: true }).success,
    false,
  );
});

test("selfWalletLimitsSchema and selfLimitTypeParamsSchema validate personal cap inputs and clear semantics", () => {
  assert.deepEqual(
    selfWalletLimitsSchema.parse({
      perTxn: "1000.00",
      daily: "",
      monthly: null,
    }),
    { perTxn: "1000.00", daily: null, monthly: null },
  );

  assert.equal(selfWalletLimitsSchema.safeParse({}).success, false);
  assert.equal(selfWalletLimitsSchema.safeParse({ perTxn: "0.00" }).success, false);
  assert.equal(selfWalletLimitsSchema.safeParse({ perTxn: "100.00", extra: true }).success, false);

  assert.deepEqual(selfLimitTypeParamsSchema.parse({ id: "3", type: "DAILY" }), {
    id: 3,
    type: "DAILY",
  });
  assert.equal(selfLimitTypeParamsSchema.safeParse({ id: "3", type: "YEARLY" }).success, false);
});
