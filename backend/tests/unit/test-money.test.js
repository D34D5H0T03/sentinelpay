import test from "node:test";
import assert from "node:assert/strict";

import {
  toPaisa,
  fromPaisa,
  addMoney,
  subtractMoney,
  compareMoney,
  clampNonNegativeMoney,
  normalizeMoney,
  isPositiveMoney,
} from "../../src/lib/money.js";

test("toPaisa parses valid decimal strings and normalizes negative zero", () => {
  assert.equal(toPaisa(null), 0);
  assert.equal(toPaisa(undefined), 0);
  assert.equal(toPaisa(""), 0);
  assert.equal(toPaisa("0.00"), 0);
  assert.equal(toPaisa("-0.00"), 0);
  assert.equal(toPaisa("5"), 500);
  assert.equal(toPaisa("1200.5"), 120050);
  assert.equal(toPaisa("1200.50"), 120050);
  assert.equal(toPaisa("-100000.00"), -10000000);
});

test("toPaisa rejects malformed strings or unsafe integer overflow", () => {
  assert.throws(() => toPaisa("12.345"), TypeError);
  assert.throws(() => toPaisa("abc"), TypeError);
  assert.throws(() => toPaisa("12,00.00"), TypeError);
  assert.throws(() => toPaisa("900719925474099.00"), RangeError);
});

test("fromPaisa formats integer paisa back to two-decimal strings", () => {
  assert.equal(fromPaisa(0), "0.00");
  assert.equal(fromPaisa(5), "0.05");
  assert.equal(fromPaisa(120050), "1200.50");
  assert.equal(fromPaisa(-505), "-5.05");
  assert.throws(() => fromPaisa(12.5), TypeError);
});

test("arithmetic and comparison helpers operate without float drift", () => {
  assert.equal(addMoney("0.10", "0.20"), "0.30");
  assert.equal(addMoney("1200.00", "5.00"), "1205.00");
  assert.equal(subtractMoney("50000.00", "1200.00"), "48800.00");
  assert.equal(subtractMoney("100.00", "150.00"), "-50.00");
  assert.equal(clampNonNegativeMoney("-10.00"), "0.00");
  assert.equal(clampNonNegativeMoney("25.5"), "25.50");
  assert.equal(normalizeMoney("1200"), "1200.00");
  assert.equal(normalizeMoney("1200.5"), "1200.50");
  assert.equal(isPositiveMoney("0.01"), true);
  assert.equal(isPositiveMoney("0.00"), false);
  assert.equal(isPositiveMoney("-5.00"), false);
  assert.ok(compareMoney("100.00", "99.99") > 0);
  assert.equal(compareMoney("50.0", "50.00"), 0);
});
