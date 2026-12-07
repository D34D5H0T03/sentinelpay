import test from "node:test";
import assert from "node:assert/strict";

import { toCamelCase, mapRow, mapRows } from "../../src/lib/case.js";
import { getPagination, buildPagination } from "../../src/lib/pagination.js";
import { maskName, maskReversalReason, PUBLIC_REVERSAL_REASON } from "../../src/lib/format.js";
import * as constants from "../../src/lib/constants.js";

test("case helpers convert snake_case keys to camelCase", () => {
  assert.equal(toCamelCase("wallet_no"), "walletNo");
  assert.equal(toCamelCase("running_balance"), "runningBalance");
  assert.equal(mapRow(null), null);

  assert.deepEqual(mapRow({ wallet_id: 1, wallet_no: "01711111111" }), {
    walletId: 1,
    walletNo: "01711111111",
  });

  assert.deepEqual(mapRows([{ fee_flat: "5.00" }]), [{ feeFlat: "5.00" }]);
});

test("pagination helpers compute offsets, enforce cap, and build response envelope", () => {
  assert.deepEqual(getPagination({}), { page: 1, pageSize: 20, offset: 0 });
  assert.deepEqual(getPagination({ page: 3, pageSize: 10 }), {
    page: 3,
    pageSize: 10,
    offset: 20,
  });
  assert.deepEqual(getPagination({ page: 2, pageSize: 500 }), {
    page: 2,
    pageSize: 100,
    offset: 100,
  });

  assert.deepEqual(buildPagination(["a"], 1, 10, 1), {
    items: ["a"],
    page: 1,
    pageSize: 10,
    total: 1,
  });
});

test("maskName obscures personal names while preserving two-char prefixes", () => {
  assert.equal(maskName("Kabir Ahmed"), "Ka*** Ah***");
  assert.equal(maskName("  Nusrat   Jahan "), "Nu*** Ja***");
  assert.equal(maskName("A"), "A***");
  assert.equal(maskName("   "), "");
  assert.equal(maskName(null), "");
});

test("maskReversalReason hides internal reversal notes from non-privileged callers", () => {
  assert.equal(maskReversalReason("Lunch split", false, false), "Lunch split");
  assert.equal(
    maskReversalReason("Fraud confirmed by team", true, false),
    PUBLIC_REVERSAL_REASON,
  );
  assert.equal(
    maskReversalReason("Fraud confirmed by team", true, true),
    "Fraud confirmed by team",
  );
});

test("constants freeze SQL enum definitions", () => {
  assert.equal(Object.isFrozen(constants.ROLES), true);
  assert.equal(Object.isFrozen(constants.WALLET_STATUSES), true);
  assert.equal(Object.isFrozen(constants.TXN_TYPES), true);
  assert.deepEqual(Object.values(constants.WALLET_STATUSES), [
    "ACTIVE",
    "FROZEN",
    "CLOSED",
  ]);
});
