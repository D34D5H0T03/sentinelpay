import test from "node:test";
import assert from "node:assert/strict";

// Ensure config/env.js can load even when unit tests run without --env-file=.env.
process.env.NODE_ENV ??= "test";
process.env.DB_HOST ??= "127.0.0.1";
process.env.DB_PORT ??= "3306";
process.env.DB_USER ??= "sentinel_app";
process.env.DB_PASSWORD ??= "test_password";
process.env.DB_NAME ??= "sentinelpay";
process.env.DB_TIMEZONE ??= "+06:00";
process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-bytes-long";

const { getOwnedWallet, getReadableWallet } = await import(
  "../../src/modules/wallets/wallets.service.js"
);

function mockWalletConn(row) {
  return {
    async execute() {
      return [row ? [row] : []];
    },
  };
}

const SAMPLE_WALLET_ROW = {
  wallet_id: 1,
  holder_id: 10,
  user_id: 3,
  wallet_no: "01711111111",
  label: "Main",
  status: "ACTIVE",
  wallet_type: "PERSONAL",
  opened_at: "2026-12-01T00:00:00.000Z",
  closed_at: null,
  balance: "500.00",
  holder_type: "CUSTOMER",
  full_name: "Demo Customer One",
  phone: "01711111111",
  kyc_status: "VERIFIED",
};

test("getOwnedWallet returns wallet for matching holder and 404 for others", async () => {
  const conn = mockWalletConn(SAMPLE_WALLET_ROW);
  const emptyConn = mockWalletConn(null);

  const owner = { roles: ["CUSTOMER"], holder: { id: 10 } };
  const otherCustomer = { roles: ["CUSTOMER"], holder: { id: 11 } };
  const staffWithoutHolder = { roles: ["ADMIN"], holder: null };

  const wallet = await getOwnedWallet(owner, 1, conn);
  assert.equal(wallet.walletId, 1);
  assert.equal(wallet.holderId, 10);

  await assert.rejects(() => getOwnedWallet(owner, 99, emptyConn), {
    code: "NOT_FOUND",
    status: 404,
  });
  await assert.rejects(() => getOwnedWallet(otherCustomer, 1, conn), {
    code: "NOT_FOUND",
    status: 404,
  });
  await assert.rejects(() => getOwnedWallet(staffWithoutHolder, 1, conn), {
    code: "NOT_FOUND",
    status: 404,
  });
});

test("getReadableWallet allows owner, admin, and auditor while hiding others with 404", async () => {
  const conn = mockWalletConn(SAMPLE_WALLET_ROW);
  const emptyConn = mockWalletConn(null);

  const owner = { roles: ["CUSTOMER"], holder: { id: 10 } };
  const otherCustomer = { roles: ["CUSTOMER"], holder: { id: 11 } };
  const admin = { roles: ["ADMIN"], holder: null };
  const auditor = { roles: ["AUDITOR"], holder: null };
  const analyst = { roles: ["FRAUD_ANALYST"], holder: null };
  const agent = { roles: ["AGENT"], holder: { id: 12 } };

  assert.equal((await getReadableWallet(owner, 1, conn)).walletId, 1);
  assert.equal((await getReadableWallet(admin, 1, conn)).walletId, 1);
  assert.equal((await getReadableWallet(auditor, 1, conn)).walletId, 1);

  for (const denied of [otherCustomer, analyst, agent]) {
    await assert.rejects(() => getReadableWallet(denied, 1, conn), {
      code: "NOT_FOUND",
      status: 404,
    });
  }

  await assert.rejects(() => getReadableWallet(admin, 99, emptyConn), {
    code: "NOT_FOUND",
    status: 404,
  });
});
