# SentinelPay

A simulated mobile financial service (MFS) platform in the style of bKash and Nagad, built for university database systems coursework (**CSE-311**).

SentinelPay enforces financial invariants directly in **MySQL 8** using stored procedures, triggers, views, check constraints, and least-privilege database grants—paired with a modular **Express 5** API (`mysql2/promise`, no ORM) and a **React 18 / Vite / Tailwind CSS** web client.

---

## Key Capabilities

- **Double-Entry Ledger & Derived Balances:** Wallet balances are never stored as mutable columns; every completed transfer posts balanced `DEBIT`/`CREDIT` entries into immutable `ledger_entries` under `POSTED` journals (`v_wallet_balances`, `v_ledger_balances`, `v_wallet_statement`, strict `0.00` trial balance).
- **Atomic Transfers & Idempotency:** `sp_post_transfer` executes `SEND_MONEY`, `SELF_TRANSFER` (fee-free transfers across a customer's own wallets), `CASH_IN`, `CASH_OUT`, and `FLOAT_LOAD` atomically with `FOR UPDATE` row locking and `(initiated_by_user_id, idempotency_key)` deduplication.
- **Tiered Global, Admin, & Customer Self-Limits:** `global_wallet_limits` defines KYC-tier ceilings (`VERIFIED`, `UNVERIFIED`, `REJECTED`), `wallet_limits` supports scheduled admin overrides, and `wallet_self_limits` lets customers enforce tighter personal caps (`LEAST(COALESCE(admin, global), COALESCE(self, ceiling))`).
- **Atomic Reversals:** `sp_reverse_transaction` reverses completed transactions (including fee refunds from `FEE_REVENUE`) while keeping ledger balance intact and masking internal admin/fraud notes from customer views.
- **Automated Fraud Detection & Cases:** `sp_run_fraud_rules` evaluates `VELOCITY`, `STRUCTURING`, and `RAPID_IN_OUT` rules to raise deduplicated `risk_alerts` and manage investigation `fraud_cases` & timelines.
- **Non-Messaging Customer Support Requests:** Customers can submit structured requests (`TRANSACTION_REVERSAL`, `FRAUD_CHECK`, `KYC_REVIEW`, `LIMIT_INCREASE`, `WALLET_UNFREEZE`) via `/support`, routed to Admin or Fraud Analysts (`/admin/support`) with one-click linked execution on approval.
- **5-Role RBAC & Audit Trail:** `CUSTOMER`, `AGENT`, `FRAUD_ANALYST`, `ADMIN`, and `AUDITOR`, backed by append-only `audit_logs` and daily volume / fee revenue reports.

---

## Repository Structure

| Path | Description |
|---|---|
| [`database/`](database/README.md) | Numbered MySQL 8 SQL scripts (`26` InnoDB tables, `14` triggers, `3` views, `3` procedures, `1` function, least-privilege grants, and demo data) |
| [`backend/`](backend/) | Express 5 modular REST API (`src/modules/`), DB check, seeders, smoke runner, unit & integration tests |
| [`frontend/`](frontend/README.md) | React 18 + Vite + Tailwind CSS SPA (`USE_MOCK` parity for standalone mode or live Express proxy) |
| [`schema.html`](schema.html) | Static visual ER diagram showing all 26 tables and 39 foreign key references |
| [`CODEBASE_ARCHITECTURE.md`](CODEBASE_ARCHITECTURE.md) | Full-stack architecture, module layout, triggers, procedures, and security notes |
| [`docs/api.md`](docs/api.md) | Frontend–backend API contract and route access matrix |
| [`run-tests.sh`](run-tests.sh) | Full automated test runner (`22` suites: unit tests + `21` isolated integration suites) |

---

## Quick Start

### Prerequisites
- **MySQL 8.0.16+** (with `mysql` CLI client)
- **Node.js 20.6+** (`--env-file` support) and **npm**
- `curl` and `jq` (for bash integration suites)

### 1. Initialize Database & Seed Demo Accounts

```bash
# 1. Create schema, routines, reference data, sentinel_app grants, and demo records
./database/reset.sh --demo

# 2. Install backend dependencies and configure backend/.env from backend/.env.example
npm --prefix backend install
cp backend/.env.example backend/.env
# Edit backend/.env with DB_HOST, DB_PORT, DB_USER=sentinel_app, DB_PASSWORD, DB_NAME=sentinelpay,
# DB_TIMEZONE=+06:00, JWT_SECRET (>=32 chars), and DEMO_USER_PASSWORD (8–72 bytes)

# 3. Hash real bcrypt passwords onto demo accounts and verify DB invariants
npm --prefix backend run seed:users
npm --prefix backend run db:check

# 4. (Optional) Populate realistic synthetic Velocity / Structuring / Rapid-In-Out fraud test data
npm --prefix backend run seed:synthetic
```

### 2. Run the Application

**Development mode (Vite dev server with `/api` proxy -> Express on `:8080`):**

```bash
npm --prefix backend run dev
npm --prefix frontend install
npm --prefix frontend run dev
```

Open `http://localhost:5173`. *(Set `VITE_USE_MOCK=false` in `frontend/.env` to connect to the live backend.)*

**Single-server production bundle mode:**

```bash
npm --prefix frontend run build
npm --prefix backend start
```

Open `http://localhost:8080` (Express serves `frontend/dist` and API routes from the same origin).

---

## Demo Accounts

After running `./database/reset.sh --demo` and `npm --prefix backend run seed:users`, all 6 demo accounts share `DEMO_USER_PASSWORD` from `backend/.env`:

| Role | Phone | Notes |
|---|---|---|
| `ADMIN` | `01700000000` | Users, KYC queue, global/wallet limits, reversals, support queue |
| `FRAUD_ANALYST` | `01700000001` | Fraud detection engine, alerts, cases, analytics, `FRAUD_CHECK` support queue |
| `CUSTOMER` | `01711111111` | Verified customer (Main wallet seeded with balance) |
| `CUSTOMER` | `01722222222` | Verified customer |
| `AGENT` | `01733333333` | Agent `AG-DHK-001` (`Cash in`, `Cash out`, float history) |
| `AUDITOR` | `01788888888` | Read-only ledger, trial balance, transactions, reports, audit logs |

---

## Testing & Verification

```bash
# Run the full 22-suite test runner (unit tests + 21 integration suites on port 18080)
./run-tests.sh

# Run backend unit tests only
node --test backend/tests/unit/*.test.js

# Run fast 9-check live smoke suite against a running server on :8080
npm --prefix backend run smoke

# Verify database privileges, timezone (+06:00), table count (26), and 0.00 trial balance
npm --prefix backend run db:check
```

> **Before a live demo:** Running `./run-tests.sh` creates ephemeral test accounts and transactions in MySQL. Run `./database/reset.sh --demo && npm --prefix backend run seed:users` (and optionally `seed:synthetic`) afterward to restore a clean presentation state.
