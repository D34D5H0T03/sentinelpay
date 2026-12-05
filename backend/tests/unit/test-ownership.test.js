import test from "node:test";
import assert from "node:assert/strict";

import {
  hasAnyRole,
  assertWalletOwnedBy,
  assertWalletReadableBy,
} from "../../src/lib/ownership.js";

test("hasAnyRole checks role membership safely", () => {
  assert.equal(hasAnyRole(null, ["ADMIN"]), false);
  assert.equal(hasAnyRole({}, ["ADMIN"]), false);
  assert.equal(hasAnyRole({ roles: ["CUSTOMER"] }, ["ADMIN", "AUDITOR"]), false);
  assert.equal(
    hasAnyRole({ roles: ["CUSTOMER", "AUDITOR"] }, ["ADMIN", "AUDITOR"]),
    true,
  );
});

test("assertWalletOwnedBy allows matching holder and hides mismatch with 404", () => {
  const wallet = { walletId: 1, holderId: 10 };
  const owner = { roles: ["CUSTOMER"], holder: { id: 10 } };
  const otherCustomer = { roles: ["CUSTOMER"], holder: { id: 11 } };
  const staffWithoutHolder = { roles: ["ADMIN"], holder: null };

  assert.doesNotThrow(() => assertWalletOwnedBy(wallet, owner));
  assert.throws(() => assertWalletOwnedBy(null, owner), {
    code: "NOT_FOUND",
    status: 404,
  });
  assert.throws(() => assertWalletOwnedBy(wallet, otherCustomer), {
    code: "NOT_FOUND",
    status: 404,
  });
  assert.throws(() => assertWalletOwnedBy(wallet, staffWithoutHolder), {
    code: "NOT_FOUND",
    status: 404,
  });
});

test("assertWalletReadableBy allows owner, admin, and auditor while hiding others with 404", () => {
  const wallet = { walletId: 1, holderId: 10 };
  const owner = { roles: ["CUSTOMER"], holder: { id: 10 } };
  const otherCustomer = { roles: ["CUSTOMER"], holder: { id: 11 } };
  const admin = { roles: ["ADMIN"], holder: null };
  const auditor = { roles: ["AUDITOR"], holder: null };
  const analyst = { roles: ["FRAUD_ANALYST"], holder: null };
  const agent = { roles: ["AGENT"], holder: { id: 12 } };

  assert.doesNotThrow(() => assertWalletReadableBy(wallet, owner));
  assert.doesNotThrow(() => assertWalletReadableBy(wallet, admin));
  assert.doesNotThrow(() => assertWalletReadableBy(wallet, auditor));

  for (const denied of [otherCustomer, analyst, agent]) {
    assert.throws(() => assertWalletReadableBy(wallet, denied), {
      code: "NOT_FOUND",
      status: 404,
    });
  }

  assert.throws(() => assertWalletReadableBy(null, admin), {
    code: "NOT_FOUND",
    status: 404,
  });
});
