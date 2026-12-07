import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";

import { createApp } from "../../src/app.js";
import { closePool, db } from "../../src/config/db.js";
import { signAuthToken } from "../../src/lib/jwt.js";
import { postTransfer } from "../../src/modules/ledger/ledger.service.js";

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

async function startIsolatedAppServer() {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  return {
    baseUrl: `http://127.0.0.1:${port}/api`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function registerCustomerAndWallet(baseUrl, fullName, prefix) {
  const phone = randomPhone(prefix);
  const res = await apiRequest(baseUrl, "POST", "/auth/register", null, {
    fullName,
    phone,
    dateOfBirth: "1999-06-15",
    address: "Dhaka",
    password: "ConcurrencyPass123!",
  });
  assert.equal(res.status, 201);

  const cookie = `sentinelpay_token=${signAuthToken(res.body.id)}`;
  const walletsRes = await apiRequest(baseUrl, "GET", "/wallets", cookie);
  assert.equal(walletsRes.status, 200);

  return {
    userId: res.body.id,
    phone,
    cookie,
    wallet: walletsRes.body[0],
  };
}

async function getSystemActorCookies() {
  const [[admin]] = await db.execute(
    "SELECT user_id FROM app_users WHERE phone = ?",
    ["01700000000"],
  );
  const [[agent]] = await db.execute(
    "SELECT user_id FROM app_users WHERE phone = ?",
    ["01733333333"],
  );

  assert.ok(admin?.user_id, "Demo admin user must exist");
  assert.ok(agent?.user_id, "Demo agent user must exist");

  return {
    adminId: Number(admin.user_id),
    adminCookie: `sentinelpay_token=${signAuthToken(admin.user_id)}`,
    agentId: Number(agent.user_id),
  };
}

async function assertAllLedgerInvariants() {
  // 1. Trial balance across all accounts equals 0.00.
  const [[tb]] = await db.execute(
    "SELECT SUM(balance) AS total FROM v_ledger_balances",
  );
  assert.equal(tb.total, "0.00");

  // 2. Every POSTED journal is balanced (>= 2 lines, debits = credits).
  const [unbalanced] = await db.execute(
    `SELECT j.journal_id
     FROM ledger_journals j
     LEFT JOIN ledger_entries e ON e.journal_id = j.journal_id
     WHERE j.status = 'POSTED'
     GROUP BY j.journal_id
     HAVING COUNT(e.entry_id) < 2
         OR COALESCE(SUM(CASE WHEN e.side = 'DEBIT'  THEN e.amount ELSE 0 END), 0)
         <> COALESCE(SUM(CASE WHEN e.side = 'CREDIT' THEN e.amount ELSE 0 END), 0)`,
  );
  assert.equal(unbalanced.length, 0);

  // 3. No WALLET ledger account holds a negative balance.
  const [negativeWallets] = await db.execute(
    `SELECT ledger_account_id, balance
     FROM v_ledger_balances
     WHERE account_kind = 'WALLET' AND balance < 0`,
  );
  assert.equal(negativeWallets.length, 0);

  // 4. Every COMPLETED or REVERSED transaction has 1 POSTED journal; FAILED has 0.
  const [missingJournal] = await db.execute(
    `SELECT t.transaction_id
     FROM transactions t
     LEFT JOIN ledger_journals j
       ON j.transaction_id = t.transaction_id
      AND j.status = 'POSTED'
     WHERE t.status IN ('COMPLETED', 'REVERSED')
     GROUP BY t.transaction_id
     HAVING COUNT(j.journal_id) <> 1`,
  );
  assert.equal(missingJournal.length, 0);

  const [failedWithJournal] = await db.execute(
    `SELECT t.transaction_id
     FROM transactions t
     JOIN ledger_journals j ON j.transaction_id = t.transaction_id
     WHERE t.status = 'FAILED'`,
  );
  assert.equal(failedWithJournal.length, 0);
}

after(async () => {
  await closePool();
});

test("parallel double-reversal allows exactly one 201 and one 409 ALREADY_REVERSED", async (t) => {
  const { baseUrl, close } = await startIsolatedAppServer();
  t.after(close);

  const { adminId, adminCookie, agentId } = await getSystemActorCookies();
  const sender = await registerCustomerAndWallet(baseUrl, "Double Rev Sender", "018");
  const recipient = await registerCustomerAndWallet(baseUrl, "Double Rev Recip", "019");

  await postTransfer({
    type: "FLOAT_LOAD",
    userId: adminId,
    idempotencyKey: crypto.randomUUID(),
    sourceRef: "SETTLEMENT",
    destRef: "AG-DHK-001",
    amount: "500.00",
    note: "Slice 8C float top-up",
  });

  await postTransfer({
    type: "CASH_IN",
    userId: agentId,
    idempotencyKey: crypto.randomUUID(),
    sourceRef: "AG-DHK-001",
    destRef: sender.phone,
    amount: "100.00",
    note: "Double reversal test funding",
  });

  const sendRes = await apiRequest(baseUrl, "POST", "/transactions/send", sender.cookie, {
    fromWalletId: sender.wallet.walletId,
    toWalletNo: recipient.wallet.walletNo,
    amount: "60.00",
    note: "Transfer to double reverse",
    idempotencyKey: crypto.randomUUID(),
  });
  assert.equal(sendRes.status, 201);
  const originalTxnId = sendRes.body.transactionId;

  const [rev1, rev2] = await Promise.all([
    apiRequest(baseUrl, "POST", `/admin/transactions/${originalTxnId}/reverse`, adminCookie, {
      reason: "Concurrent click attempt one",
    }),
    apiRequest(baseUrl, "POST", `/admin/transactions/${originalTxnId}/reverse`, adminCookie, {
      reason: "Concurrent click attempt two",
    }),
  ]);

  const outcomes = [rev1, rev2];
  const successes = outcomes.filter((r) => r.status === 201);
  const conflicts = outcomes.filter((r) => r.status === 409);

  assert.equal(successes.length, 1, `Expected 1 success, got ${JSON.stringify(outcomes)}`);
  assert.equal(conflicts.length, 1, `Expected 1 409, got ${JSON.stringify(outcomes)}`);
  assert.equal(successes[0].body.originalStatus, "REVERSED");
  assert.equal(successes[0].body.amount, "60.00");
  assert.equal(successes[0].body.feeRefunded, "5.00");
  assert.equal(conflicts[0].body.error.code, "ALREADY_REVERSED");

  const senderAfter = await apiRequest(
    baseUrl,
    "GET",
    `/wallets/${sender.wallet.walletId}`,
    sender.cookie,
  );
  const recipientAfter = await apiRequest(
    baseUrl,
    "GET",
    `/wallets/${recipient.wallet.walletId}`,
    recipient.cookie,
  );
  assert.equal(senderAfter.body.balance, "100.00");
  assert.equal(recipientAfter.body.balance, "0.00");

  const [[revCount]] = await db.execute(
    "SELECT COUNT(*) AS cnt FROM transactions WHERE reversal_of_transaction_id = ?",
    [originalTxnId],
  );
  assert.equal(Number(revCount.cnt), 1);

  const [[revAuditCount]] = await db.execute(
    `SELECT COUNT(*) AS cnt
     FROM audit_logs
     WHERE action = 'TRANSACTION_REVERSED'
       AND entity_type = 'TRANSACTION'
       AND entity_id = ?`,
    [originalTxnId],
  );
  assert.equal(Number(revAuditCount.cnt), 1);

  const [[rejAuditCount]] = await db.execute(
    `SELECT COUNT(*) AS cnt
     FROM audit_logs
     WHERE action = 'TRANSACTION_REVERSAL_REJECTED'
       AND entity_type = 'TRANSACTION'
       AND entity_id = ?`,
    [originalTxnId],
  );
  assert.equal(Number(rejAuditCount.cnt), 1);

  await assertAllLedgerInvariants();
});

test("concurrent reversal vs recipient spend serializes on account lock with consistent state", async (t) => {
  const { baseUrl, close } = await startIsolatedAppServer();
  t.after(close);

  const { adminCookie, agentId } = await getSystemActorCookies();
  const sender = await registerCustomerAndWallet(baseUrl, "Race Rev Sender", "016");
  const recipient = await registerCustomerAndWallet(baseUrl, "Race Rev Recip", "017");
  const thirdParty = await registerCustomerAndWallet(baseUrl, "Race Rev Outlet", "015");

  await postTransfer({
    type: "CASH_IN",
    userId: agentId,
    idempotencyKey: crypto.randomUUID(),
    sourceRef: "AG-DHK-001",
    destRef: sender.phone,
    amount: "200.00",
    note: "Reversal race funding",
  });

  const sendRes = await apiRequest(baseUrl, "POST", "/transactions/send", sender.cookie, {
    fromWalletId: sender.wallet.walletId,
    toWalletNo: recipient.wallet.walletNo,
    amount: "100.00",
    note: "Contested transfer",
    idempotencyKey: crypto.randomUUID(),
  });
  assert.equal(sendRes.status, 201);
  const contestedTxnId = sendRes.body.transactionId;

  // Recipient holds 100.00; reversal tries to pull 100.00 while recipient tries to spend 90.00 + 5.00 fee.
  const [reverseOutcome, spendOutcome] = await Promise.all([
    apiRequest(baseUrl, "POST", `/admin/transactions/${contestedTxnId}/reverse`, adminCookie, {
      reason: "Concurrent reversal vs spend race",
    }),
    apiRequest(baseUrl, "POST", "/transactions/send", recipient.cookie, {
      fromWalletId: recipient.wallet.walletId,
      toWalletNo: thirdParty.wallet.walletNo,
      amount: "90.00",
      note: "Attempted rapid outflow",
      idempotencyKey: crypto.randomUUID(),
    }),
  ]);

  const [senderAfter, recipientAfter, thirdPartyAfter] = await Promise.all([
    apiRequest(baseUrl, "GET", `/wallets/${sender.wallet.walletId}`, sender.cookie),
    apiRequest(baseUrl, "GET", `/wallets/${recipient.wallet.walletId}`, recipient.cookie),
    apiRequest(baseUrl, "GET", `/wallets/${thirdParty.wallet.walletId}`, thirdParty.cookie),
  ]);

  if (reverseOutcome.status === 201) {
    assert.equal(spendOutcome.status, 422);
    assert.equal(spendOutcome.body.error.code, "INSUFFICIENT_FUNDS");
    assert.equal(senderAfter.body.balance, "200.00");
    assert.equal(recipientAfter.body.balance, "0.00");
    assert.equal(thirdPartyAfter.body.balance, "0.00");
  } else {
    assert.equal(spendOutcome.status, 201);
    assert.equal(reverseOutcome.status, 422);
    assert.equal(reverseOutcome.body.error.code, "REVERSAL_INSUFFICIENT_FUNDS");
    assert.equal(senderAfter.body.balance, "95.00");
    assert.equal(recipientAfter.body.balance, "5.00");
    assert.equal(thirdPartyAfter.body.balance, "90.00");
  }

  await assertAllLedgerInvariants();
});
