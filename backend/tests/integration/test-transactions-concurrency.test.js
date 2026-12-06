import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";

import { createApp } from "../../src/app.js";
import { closePool, db } from "../../src/config/db.js";
import { postTransfer } from "../../src/modules/ledger/ledger.service.js";
import { signAuthToken } from "../../src/lib/jwt.js";

function randomPhone(prefix) {
  const suffix = String(Math.floor(10000000 + Math.random() * 89999999));
  return `${prefix}${suffix}`;
}

async function apiRequest(baseUrl, method, path, cookie, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const payload = await response.json();
  return { status: response.status, body: payload };
}

test("parallel sends from one wallet allow exactly one success and preserve all ledger invariants", async (t) => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await closePool();
  });

  const phoneA = randomPhone("018");
  const phoneB = randomPhone("019");
  const password = "ConcurrencyTestPass123!";

  // Register two isolated test customers directly through the API.
  const regA = await apiRequest(baseUrl, "POST", "/auth/register", null, {
    fullName: "Race Sender",
    phone: phoneA,
    dateOfBirth: "2000-01-10",
    address: "Dhaka",
    password,
  });
  assert.equal(regA.status, 201);

  const regB = await apiRequest(baseUrl, "POST", "/auth/register", null, {
    fullName: "Race Receiver",
    phone: phoneB,
    dateOfBirth: "2000-02-15",
    address: "Dhaka",
    password,
  });
  assert.equal(regB.status, 201);

  const cookieA = `sentinelpay_token=${signAuthToken(regA.body.id)}`;
  const cookieB = `sentinelpay_token=${signAuthToken(regB.body.id)}`;

  const walletsA = await apiRequest(baseUrl, "GET", "/wallets", cookieA);
  const walletA = walletsA.body[0];

  const walletsB = await apiRequest(baseUrl, "GET", "/wallets", cookieB);
  const walletB = walletsB.body[0];

  // Fund Sender with 100.00 via CASH_IN from demo agent AG-DHK-001.
  const [[agent]] = await db.execute(
    "SELECT user_id FROM app_users WHERE phone = ?",
    ["01733333333"],
  );
  const funded = await postTransfer({
    type: "CASH_IN",
    userId: Number(agent.user_id),
    idempotencyKey: crypto.randomUUID(),
    sourceRef: "AG-DHK-001",
    destRef: phoneA,
    amount: "100.00",
    note: "Concurrency test funding",
  });
  assert.equal(funded.httpStatus, 201);
  assert.equal(funded.transaction.status, "COMPLETED");

  // Fire two parallel sends of 60.00 (+ 5.00 fee = 65.00 each, 130.00 > 100.00).
  const [res1, res2] = await Promise.all([
    apiRequest(baseUrl, "POST", "/transactions/send", cookieA, {
      fromWalletId: walletA.walletId,
      toWalletNo: walletB.walletNo,
      amount: "60.00",
      note: "Parallel attempt 1",
      idempotencyKey: crypto.randomUUID(),
    }),
    apiRequest(baseUrl, "POST", "/transactions/send", cookieA, {
      fromWalletId: walletA.walletId,
      toWalletNo: walletB.walletNo,
      amount: "60.00",
      note: "Parallel attempt 2",
      idempotencyKey: crypto.randomUUID(),
    }),
  ]);

  const outcomes = [res1, res2];
  const successes = outcomes.filter((r) => r.status === 201);
  const failures = outcomes.filter((r) => r.status === 422);

  assert.equal(successes.length, 1, `Expected 1 success, got ${JSON.stringify(outcomes)}`);
  assert.equal(failures.length, 1, `Expected 1 failure, got ${JSON.stringify(outcomes)}`);
  assert.equal(successes[0].body.status, "COMPLETED");
  assert.equal(failures[0].body.error.code, "INSUFFICIENT_FUNDS");

  // Verify final balances (Sender: 100 - 65 = 35.00, Receiver: 60.00).
  const afterA = await apiRequest(baseUrl, "GET", `/wallets/${walletA.walletId}`, cookieA);
  const afterB = await apiRequest(baseUrl, "GET", `/wallets/${walletB.walletId}`, cookieB);
  assert.equal(afterA.body.balance, "35.00");
  assert.equal(afterB.body.balance, "60.00");

  // Invariant 1: Trial balance is exactly "0.00".
  const [[tb]] = await db.execute(
    "SELECT SUM(balance) AS total FROM v_ledger_balances",
  );
  assert.equal(tb.total, "0.00");

  // Invariant 2: Every POSTED journal is balanced (debits = credits, >= 2 lines).
  const [unbalancedJournals] = await db.execute(
    `SELECT j.journal_id
     FROM ledger_journals j
     LEFT JOIN ledger_entries e ON e.journal_id = j.journal_id
     WHERE j.status = 'POSTED'
     GROUP BY j.journal_id
     HAVING COUNT(e.entry_id) < 2
         OR COALESCE(SUM(CASE WHEN e.side = 'DEBIT'  THEN e.amount ELSE 0 END), 0)
         <> COALESCE(SUM(CASE WHEN e.side = 'CREDIT' THEN e.amount ELSE 0 END), 0)`,
  );
  assert.equal(unbalancedJournals.length, 0);

  // Invariant 3: No WALLET ledger account has a negative balance.
  const [negativeWallets] = await db.execute(
    `SELECT ledger_account_id, balance
     FROM v_ledger_balances
     WHERE account_kind = 'WALLET' AND balance < 0`,
  );
  assert.equal(negativeWallets.length, 0);

  // Invariant 4: Every COMPLETED transaction has 1 POSTED journal; FAILED transactions have 0 journals.
  const [completedMissingJournal] = await db.execute(
    `SELECT t.transaction_id
     FROM transactions t
     LEFT JOIN ledger_journals j ON j.transaction_id = t.transaction_id AND j.status = 'POSTED'
     WHERE t.status = 'COMPLETED'
     GROUP BY t.transaction_id
     HAVING COUNT(j.journal_id) <> 1`,
  );
  assert.equal(completedMissingJournal.length, 0);

  const [failedWithJournal] = await db.execute(
    `SELECT t.transaction_id
     FROM transactions t
     JOIN ledger_journals j ON j.transaction_id = t.transaction_id
     WHERE t.status = 'FAILED'`,
  );
  assert.equal(failedWithJournal.length, 0);
});
