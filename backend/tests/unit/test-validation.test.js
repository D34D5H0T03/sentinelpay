import test from "node:test";
import assert from "node:assert/strict";

import {
  emptyToUndefined,
  idempotencyKeySchema,
  isValidCalendarDate,
  moneyInputSchema,
  optionalDateSchema,
  optionalPositiveIntSchema,
  phoneSchema,
  walletNoSchema,
} from "../../src/lib/validation.js";

test("phoneSchema enforces Bangladeshi 01[3-9] 11-digit format", () => {
  assert.equal(phoneSchema.parse(" 01711111111 "), "01711111111");
  assert.equal(phoneSchema.safeParse("01211111111").success, false);
  assert.equal(phoneSchema.safeParse("0171111111").success, false);
});

test("walletNoSchema, moneyInputSchema, and idempotencyKeySchema validate formats", () => {
  assert.equal(walletNoSchema.parse(" AG-DHK-001 "), "AG-DHK-001");
  assert.equal(walletNoSchema.safeParse("12").success, false);

  assert.equal(moneyInputSchema.parse(" 1200.50 "), "1200.50");
  assert.equal(moneyInputSchema.safeParse("12.345").success, false);
  assert.equal(moneyInputSchema.safeParse(1200).success, false);

  const uuid = "7f9c2d10-1b4c-4c88-9b34-1234567890ab";
  assert.equal(idempotencyKeySchema.parse(uuid), uuid);
  assert.equal(idempotencyKeySchema.safeParse("not-uuid").success, false);
});

test("date and optional query helpers normalize empty strings and bounds", () => {
  assert.equal(emptyToUndefined(""), undefined);
  assert.equal(emptyToUndefined("abc"), "abc");

  assert.equal(isValidCalendarDate("2026-12-06"), true);
  assert.equal(isValidCalendarDate("2026-02-30"), false);

  assert.equal(optionalDateSchema.parse(""), undefined);
  assert.equal(optionalDateSchema.parse("2026-12-06"), "2026-12-06");
  assert.equal(optionalDateSchema.safeParse("2026-02-30").success, false);

  const bounded = optionalPositiveIntSchema(100);
  assert.equal(bounded.parse(""), undefined);
  assert.equal(bounded.parse("20"), 20);
  assert.equal(bounded.safeParse("101").success, false);
  assert.equal(bounded.safeParse("0").success, false);
});
