import assert from "node:assert/strict";
import crypto from "node:crypto";

const port = process.env.PORT || 8080;
const baseUrl = (process.env.API_BASE_URL || `http://127.0.0.1:${port}`).replace(
  /\/+$/,
  "",
);
const demoPassword = process.env.DEMO_USER_PASSWORD;

if (!demoPassword) {
  console.error("ERROR: DEMO_USER_PASSWORD is missing from backend/.env.");
  process.exit(2);
}

class SessionClient {
  constructor(label) {
    this.label = label;
    this.cookieHeader = "";
  }

  async request(method, path, { body, expectedStatus } = {}) {
    const headers = {
      Accept: "application/json",
      ...(this.cookieHeader ? { Cookie: this.cookieHeader } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    };

    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

    const setCookies =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : [];
    if (setCookies.length > 0) {
      this.cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
    }

    const data = await res.json().catch(() => null);

    if (expectedStatus !== undefined) {
      const allowed = Array.isArray(expectedStatus)
        ? expectedStatus
        : [expectedStatus];
      if (!allowed.includes(res.status)) {
        throw new Error(
          `[${this.label}] ${method} ${path} expected ${allowed.join("|")} but got ${res.status}: ${JSON.stringify(data)}`,
        );
      }
    }

    return { status: res.status, data };
  }

  async login(phone, password) {
    const res = await this.request("POST", "/api/auth/login", {
      body: { phone, password },
      expectedStatus: 200,
    });
    return res.data;
  }
}

let passedSteps = 0;
function stepPass(name) {
  passedSteps += 1;
  console.log(`  PASS  ${name}`);
}

async function main() {
  console.log(`SentinelPay Smoke Suite -> ${baseUrl}\n`);

  const anon = new SessionClient("anon");
  const health = await anon.request("GET", "/api/health", { expectedStatus: 200 });
  assert.equal(health.data.status, "ok");
  stepPass("Health endpoint ok");

  const admin = new SessionClient("ADMIN");
  await admin.login("01700000000", demoPassword);
  stepPass("Admin login");

  const dash = await admin.request("GET", "/api/admin/dashboard", {
    expectedStatus: 200,
  });
  assert.equal(dash.data.ledgerBalanced, true);
  await admin.request("GET", "/api/admin/users", { expectedStatus: 200 });
  await admin.request("GET", "/api/admin/agents", { expectedStatus: 200 });
  await admin.request("GET", "/api/admin/wallets", { expectedStatus: 200 });
  await admin.request("GET", "/api/admin/fee-rules", { expectedStatus: 200 });
  await admin.request("GET", "/api/risk-rules", { expectedStatus: 200 });
  await admin.request("POST", "/api/admin/float-load", {
    body: {
      agentWalletNo: "AG-DHK-001",
      amount: "1000.00",
      idempotencyKey: crypto.randomUUID(),
    },
    expectedStatus: 201,
  });
  stepPass("Admin reads + float load");

  const uniqueTail = `${String(Date.now()).slice(-6)}${String(process.pid % 100).padStart(2, "0")}`;
  const auditorPhone = `019${uniqueTail}`;
  const auditorPass = "SmokeAuditor123!";
  await admin.request("POST", "/api/admin/users", {
    body: {
      phone: auditorPhone,
      email: `smoke.auditor.${uniqueTail}@sentinelpay.local`,
      password: auditorPass,
      roles: ["AUDITOR"],
    },
    expectedStatus: 201,
  });
  stepPass("Admin provisioned smoke AUDITOR user");

  const agent = new SessionClient("AGENT");
  await agent.login("01733333333", demoPassword);
  await agent.request("GET", "/api/agent/dashboard", { expectedStatus: 200 });
  await agent.request("GET", "/api/agent/customers/lookup?phone=01711111111", {
    expectedStatus: 200,
  });
  await agent.request("POST", "/api/agent/cash-in", {
    body: {
      phone: "01711111111",
      amount: "500.00",
      idempotencyKey: crypto.randomUUID(),
    },
    expectedStatus: 201,
  });
  await agent.request("GET", "/api/agent/transactions", { expectedStatus: 200 });
  stepPass("Agent dashboard, lookup, cash-in, and history");

  const customer = new SessionClient("CUSTOMER");
  await customer.login("01711111111", demoPassword);
  const wallets = await customer.request("GET", "/api/wallets", {
    expectedStatus: 200,
  });
  const walletId = wallets.data[0].walletId;
  await customer.request("GET", `/api/wallets/${walletId}/statement`, {
    expectedStatus: 200,
  });
  const quote = await customer.request(
    "GET",
    "/api/transactions/quote?type=SEND_MONEY&amount=50.00",
    { expectedStatus: 200 },
  );
  assert.equal(quote.data.amount, "50.00");
  const send = await customer.request("POST", "/api/transactions/send", {
    body: {
      fromWalletId: walletId,
      toWalletNo: "01722222222",
      amount: "50.00",
      note: "Smoke test send",
      idempotencyKey: crypto.randomUUID(),
    },
    expectedStatus: 201,
  });
  await customer.request("GET", "/api/beneficiaries", { expectedStatus: 200 });
  await customer.request("GET", "/api/transactions", { expectedStatus: 200 });
  stepPass("Customer wallets, quote, send money, beneficiaries, and history");

  const analyst = new SessionClient("FRAUD_ANALYST");
  await analyst.login("01700000001", demoPassword);
  await analyst.request("POST", "/api/fraud/run", {
    body: {},
    expectedStatus: 200,
  });
  await analyst.request("GET", "/api/fraud/alerts", { expectedStatus: 200 });
  await analyst.request("GET", "/api/fraud/cases", { expectedStatus: 200 });
  await analyst.request("GET", "/api/fraud/stats", { expectedStatus: 200 });
  stepPass("Fraud analyst run, alerts, cases, and stats");

  const auditor = new SessionClient("AUDITOR");
  await auditor.login(auditorPhone, auditorPass);
  await auditor.request("GET", "/api/ledger/accounts", { expectedStatus: 200 });
  const tb1 = await auditor.request("GET", "/api/ledger/trial-balance", {
    expectedStatus: 200,
  });
  assert.equal(tb1.data.trialBalance, "0.00");
  assert.equal(tb1.data.isBalanced, true);
  await auditor.request("GET", "/api/reports/daily-volume", {
    expectedStatus: 200,
  });
  await auditor.request("GET", "/api/reports/fee-revenue", {
    expectedStatus: 200,
  });
  await auditor.request("GET", "/api/audit-logs", { expectedStatus: 200 });
  await auditor.request("GET", "/api/admin/transactions", {
    expectedStatus: 200,
  });
  stepPass("Auditor ledger, trial balance (0.00), reports, audit, and transactions");

  const rev = await admin.request(
    "POST",
    `/api/admin/transactions/${send.data.transactionId}/reverse`,
    {
      body: { reason: "Smoke suite automated reversal verification" },
      expectedStatus: 201,
    },
  );
  assert.equal(rev.data.originalStatus, "REVERSED");

  const tb2 = await auditor.request("GET", "/api/ledger/trial-balance", {
    expectedStatus: 200,
  });
  assert.equal(tb2.data.trialBalance, "0.00");
  assert.equal(tb2.data.isBalanced, true);
  stepPass("Admin reversal + final trial balance 0.00 verified");

  console.log(`\nSmoke suite passed (${passedSteps} checks).`);
}

main().catch((error) => {
  console.error("\nSmoke suite FAILED:", error.message);
  process.exit(1);
});
