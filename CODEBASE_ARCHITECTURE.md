# SentinelPay Codebase Architecture & Technical Report

**Updated:** 2026-12-08  
**Project Root:** `/home/abdul-basit/projects/cse-311/sentinelpay`

---

## 1. Executive Summary & Current Project Status

SentinelPay is a simulated mobile financial service (MFS) built for university database systems instruction (CSE-311). The system models core financial primitives—double-entry ledger accounting, atomic transfers, idempotency, atomic reversals, agent liquidity (`FLOAT_LOAD`, `CASH_IN`, `CASH_OUT`), KYC-based wallet limits, role-based access control, automated fraud rule evaluation (`VELOCITY`, `STRUCTURING`, `RAPID_IN_OUT`), investigation case workflows, financial reporting, and append-only auditing—without an ORM, relying directly on MySQL 8 stored routines, triggers, views, and `mysql2/promise` parameterized SQL.

### Current Implementation State

| Layer / Milestone | Status | Summary |
|---|---|---|
| **Database Schema, Triggers, Views, Reference & Demo Data** | Implemented | 26 InnoDB tables, 14 triggers, 3 views, `fn_quote_fee`, 3 stored procedures (`sp_post_transfer`, `sp_reverse_transaction`, `sp_run_fraud_rules`), 5 roles, 6 demo accounts (incl. Auditor), strict `sentinel_app` privileges. |
| **Backend Stages 0–7 (Core, Ledger, Agent, Admin, Compliance)** | Implemented & Verified | Express 5 modular API covering auth, users, reference, wallets, beneficiaries, transactions, agent, ledger, audit, reports, fees, risk-rules, and admin. |
| **Backend Stage 8 (Atomic Reversal)** | Implemented & Verified | `sp_reverse_transaction` (`09_reversal_procedure.sql`), `ledger.service.reverseTransactionInLedger`, and `POST /api/admin/transactions/:id/reverse` with concurrent reversal locking & audit trail. |
| **Backend Stage 9 (Fraud Engine, Alerts & Cases)** | Implemented & Verified | `sp_run_fraud_rules` (`09_procedures_fraud.sql`), `/api/fraud/*` run/alerts/cases/events/close/stats endpoints, and `seed-synthetic-data.js`. |
| **Backend Stage 10 (Hardening, DB TLS & Static SPA Serving)** | Implemented & Verified | `helmet` CSP + `100kb` JSON body limit (`app.js`), Express static serving + SPA GET fallback for `frontend/dist`, optional/production-enforced MySQL TLS (`DB_SSL`, `DB_SSL_CA`, `DB_SSL_REJECT_UNAUTHORIZED`), `smoke.js`, and `test-hardening.sh`. |
| **Frontend Integration & Bug Fixes (Categories 1, 2, 3)** | Implemented & Verified | `VITE_USE_MOCK=false` live API mode active (mock layer preserved); typed DTO adapters (`src/api/*.js`); modal focus fix (`Modal.jsx`); multi-role sidebar & redirect fixes; full endpoint–UI reconciliation including wallet rename, multi-role `/profile`, `REVERSAL` agent filter, analyst rule runner, future limit delete, agent edit, `/admin/holders` KYC queue, and `/admin/reports`. |

---

## 2. Repository Layout & Naming Conventions

### 2.1 Directory Tree

```text
sentinelpay/
├── CODEBASE_ARCHITECTURE.md     # This architecture report
├── README.md                    # High-level repo & quickstart guide
├── SENTINELPAY_BUILD_PLAN.md    # Master implementation blueprint & conventions
├── STAGE_8_REVERSAL.md          # Stage 8 design specification
├── run-tests.sh                 # Root full-suite test runner (unit + restarted integration)
├── docs/
│   ├── api.md                   # Complete Frontend ↔ Backend API contract
│   └── FRONTEND_NOTES.md        # Frontend architectural overview
├── database/
│   ├── README.md                # DB load guide, warnings, object counts
│   ├── reset.sh                 # Rebuilds DB from sql/*.sql (+ optional demo/90_demo_data.sql)
│   ├── demo/
│   │   └── 90_demo_data.sql     # 6 demo users (Admin, Analyst, 2 Customers, Agent, Auditor), wallets, limits, 5 sample transfers
│   └── sql/
│       ├── 00_reset_database.sql
│       ├── 01_identity.sql
│       ├── 02_wallets.sql
│       ├── 03_transactions.sql
│       ├── 04_ledger.sql
│       ├── 05_fraud.sql
│       ├── 06_audit.sql
│       ├── 07_triggers.sql
│       ├── 08_views.sql
│       ├── 09_functions.sql
│       ├── 09_procedures.sql
│       ├── 09_procedures_fraud.sql
│       ├── 09_reversal_procedure.sql
│       ├── 10_reference_data.sql
│       └── 11_privileges.sql
├── backend/
│   ├── .env                     # Active local runtime environment (git-ignored)
│   ├── .env.example             # Required environment template (incl. DB_SSL_* flags)
│   ├── package.json             # Node >=20.6, ESM ("type": "module"), Express 5 + Helmet stack
│   ├── scripts/
│   │   ├── check-db.js          # 6-point DB & privilege verifier (npm run db:check)
│   │   ├── seed-users.js        # Replaces placeholder demo password hashes (npm run seed:users)
│   │   ├── seed-synthetic-data.js # Synthetic pattern generator for fraud detection testing (npm run seed:synthetic)
│   │   └── smoke.js             # End-to-end 9-step live role/ledger smoke suite (npm run smoke)
│   ├── src/
│   │   ├── server.js            # HTTP listener + SIGINT/SIGTERM graceful shutdown
│   │   ├── app.js               # Express 5 app, Helmet CSP, body limit, /api mount, frontend/dist SPA serving
│   │   ├── routes.js            # Central /api router mounting all 15 feature modules
│   │   ├── config/
│   │   │   ├── env.js           # Validated, frozen runtime & DB TLS configuration
│   │   │   └── db.js            # mysql2/promise pool, SSL builder, session timezone init, db wrapper
│   │   ├── db/
│   │   │   └── withTransaction.js # Single-connection transaction lifecycle helper
│   │   ├── lib/                 # Shared stateless utilities (case, constants, errors, money, jwt, password, pagination, validation, format)
│   │   ├── middleware/          # Auth, RBAC, Zod validation, rate limiting, error handling, 404
│   │   └── modules/             # 15 domain modules (health, auth, users, reference, wallets,
│   │                            # beneficiaries, transactions, agent, ledger, audit, reports,
│   │                            # fees, risk-rules, fraud, admin)
│   └── tests/
│       ├── unit/                # 17 node:test files (64 tests: schemas, DB SSL env, money, errors, helpers, ownership)
│       └── integration/         # 16 bash/curl/jq suites + 2 Node HTTP concurrency tests
└── frontend/
    ├── .env / .env.example      # Active VITE_USE_MOCK=false, VITE_DEMO_USER_PASSWORD
    ├── package.json             # React 18, React Router v6, Vite, Tailwind, Recharts, Lucide
    ├── vite.config.js           # Dev port 5173, /api proxy -> http://127.0.0.1:8080
    ├── tailwind.config.js       # Class-based darkMode + CSS variable color palette
    ├── dist/                    # Built production bundle served by Express in single-origin deployments
    └── src/
        ├── main.jsx / App.jsx / routes.jsx
        ├── api/                 # config.js, http.js, and 9 domain API modules with live adapters + mock parity
        ├── auth/                # AuthContext, ProtectedRoute, RoleGate
        ├── theme/               # ThemeContext (sentinelpay_theme + system preference)
        ├── lib/                 # constants, errors, format, money, useAsync, validators
        ├── mock/                # data.js, db.js (mutable in-memory store), delay.js
        ├── components/          # layout/ (4 files) and ui/ (21 reusable primitives) + StyleGuide
        └── features/            # auth/, customer/, agent/, fraud/, admin/, common/ pages (31 pages + DemoAccounts)
```

### 2.2 File & Code Naming Conventions

| Context | Pattern | Example |
|---|---|---|
| **Database SQL files** | `<two-digit-order>_<topic>.sql` | `01_identity.sql`, `09_reversal_procedure.sql` |
| **SQL identifiers** | `snake_case`; constraints `chk_*`, `fk_*`, `uq_*`, `idx_*`, `trg_*`, `v_*`, `fn_*`, `sp_*` | `ledger_entries`, `trg_journal_bu`, `sp_reverse_transaction` |
| **Backend module files** | `<module>.<layer>.js` (`routes`, `controller`, `service`, `repository`, `schemas`) | `fraud.service.js`, `risk-rules.routes.js` |
| **Backend exports** | Default export for Express routers (`*.routes.js`); named exports for services/controllers/repos | `export default router`, `export async function postTransfer(...)` |
| **Backend tests** | `tests/unit/test-<topic>.test.js`; `tests/integration/test-<topic>.sh` (or `.test.js`) | `test-db-ssl-env.test.js`, `test-reversal-concurrency.test.js` |
| **API / JS keys** | Backend JSON emits `camelCase`; frontend API adapters translate to `snake_case` for UI components; constants use `UPPER_SNAKE` | `walletId` <-> `wallet_id`, `TXN_TYPES.SEND_MONEY` |
| **Frontend pages & components** | PascalCase `.jsx` (`*Page.jsx` under `features/<area>/`); camelCase `.js` under `api/`, `lib/`, `mock/` | `HoldersKycPage.jsx`, `ReportsPage.jsx`, `useAsync.js` |

---

## 3. Database Layer Architecture (`database/` & `backend/scripts/`)

### 3.1 Initialization & Environment Rules
- **`database/reset.sh`** executes `cat sql/*.sql | mysql -u root -p` in lexical filename order, and optionally loads `database/demo/90_demo_data.sql` when invoked with `--demo`.
- **CLI Requirement:** Triggers, functions, and procedures use `DELIMITER $$` and therefore must be loaded through the `mysql` CLI, never a Node SQL driver.
- **MySQL 8.0.16+ & Timezone:** Relies on enforced `CHECK` constraints (`MySQL 8.0.16+`) and session time zone `+06:00` (`Asia/Dhaka`) so `CURDATE()` and `NOW()` roll over daily/monthly wallet limits and daily reports at Dhaka midnight instead of UTC.

### 3.2 Schema Summary (26 InnoDB Tables)

1. **Identity (`01_identity.sql`, 5 tables):** `roles`, `app_users`, `user_roles`, `account_holders`, `agent_profiles`.
2. **Wallets (`02_wallets.sql`, 6 tables):** `wallet_types` (`PERSONAL`, `AGENT_FLOAT`), `wallets` (`ACTIVE | FROZEN | CLOSED`), `global_wallet_limits` (KYC-tier global ceilings `PER_TXN | DAILY | MONTHLY`), `wallet_limits` (per-wallet admin date-ranged overrides), `wallet_self_limits` (customer self-caps `<= ceiling`), `beneficiaries`.
3. **Transactions & Fees (`03_transactions.sql`, 4 tables):** `transaction_types`, `transactions` (unique `(initiated_by_user_id, idempotency_key)` & `reversal_of_transaction_id`), `transaction_status_history`, `fee_rules`.
4. **Double-Entry Ledger (`04_ledger.sql`, 4 tables):** `ledger_accounts` (`WALLET` or `SYSTEM`), `ledger_journals` (`PENDING | POSTED`), `ledger_entries` (`DEBIT | CREDIT`), `transfer_details`.
5. **Fraud & Compliance (`05_fraud.sql`, 5 tables, `06_audit.sql`, 1 table, & `06_support.sql`, 1 table):** `risk_rules`, `risk_rule_params`, `fraud_cases` (`OPEN | INVESTIGATING | CLOSED`), `risk_alerts` (`OPEN | IN_CASE | DISMISSED | CONFIRMED`, deduped on `(rule_id, wallet_id, window_start)`), `case_events`, `audit_logs`, `support_requests` (`TRANSACTION_REVERSAL | FRAUD_CHECK | KYC_REVIEW | LIMIT_INCREASE | WALLET_UNFREEZE`).

### 3.3 Triggers, Views, Functions, and Procedures

**14 Triggers (`07_triggers.sql`):**
- **Ledger immutability & balance (`ledger_entries`, `ledger_journals`):** Block updates/deletes on entries (`trg_entries_bu`, `trg_entries_bd`); restrict inserts to `PENDING` journals (`trg_entries_bi`); freeze `POSTED` journals (`trg_journal_bu`) after checking `COUNT(*) >= 2` and `SUM(DEBIT) = SUM(CREDIT)`; block journal deletes (`trg_journal_bd`).
- **Transaction state machine & history (`transactions`):** Lock core financial/identity fields and constrain transitions to `INITIATED -> COMPLETED|FAILED` or `COMPLETED -> REVERSED` (`trg_txn_bu`); block deletes (`trg_txn_bd`); record status transitions in `transaction_status_history` (`trg_txn_ai`, `trg_txn_au`).
- **Entity integrity & audit (`wallets`, `agent_profiles`, `audit_logs`):** Enforce holder-type/wallet-type compatibility (`trg_wallets_bi`), auto-provision wallet ledger accounts (`trg_wallets_ai`), validate agent profile holder types (`trg_agent_bi`), and enforce append-only `audit_logs` (`trg_audit_bu`, `trg_audit_bd`).

**3 Views (`08_views.sql`):**
- `v_ledger_balances`, `v_wallet_balances`, and `v_wallet_statement` (running balance via window function `SUM(...) OVER (PARTITION BY e.ledger_account_id ORDER BY e.entry_id)`).

**Stored Function & Procedures (`09_functions.sql`, `09_procedures.sql`, `09_procedures_fraud.sql`, `09_reversal_procedure.sql`):**
- **`fn_quote_fee(p_type_code, p_amount)`:** Active bracket fee quote (`fee_flat + ROUND(p_amount * fee_percent, 2)`).
- **`sp_post_transfer(...)`:** `READ COMMITTED`, idempotency replay check, distinct account verification, `fn_quote_fee`, autocommit `INITIATED` pre-log, sorted-PK `FOR UPDATE` locking on source & destination accounts, balance & active limit enforcement (`PER_TXN`, `DAILY`, `MONTHLY`), balanced `PENDING -> POSTED` journal creation, and rollback-preserving `FAILED` capture on SQL exception.
- **`sp_reverse_transaction(p_original_txn_id, p_admin_user_id, p_reason, ...)` (`09_reversal_procedure.sql`):**
  1. Validates trimmed non-empty `p_reason` (`REASON_REQUIRED`).
  2. Sets `READ COMMITTED`, begins transaction, and locks the target `transactions` row (`FOR UPDATE`). Rejects missing (`ORIGINAL_NOT_FOUND`), already-`REVERSED` (`ALREADY_REVERSED`), non-`COMPLETED` or `REVERSAL` rows (`NOT_REVERSIBLE`), and reversed limit-edge / balance shortfalls (`REVERSAL_INSUFFICIENT_FUNDS`).
  3. Checks destination wallet balance unless `allow_negative = 1` on `dst_acct`, locks all affected accounts in PK order, creates a new `REVERSAL` `transactions` row linked via `reversal_of_transaction_id`, posts inverted `ledger_entries` (returning principal and refunding `FEE_REVENUE` if `fee_amount > 0`), marks the original transaction `REVERSED`, and inserts `TRANSACTION_REVERSED` into `audit_logs` inside the same database transaction. Rejections roll back completely so retries remain possible.
- **`sp_run_fraud_rules(p_as_of, OUT p_alerts_created)` (`09_procedures_fraud.sql`):**
  1. Evaluates active rules from `risk_rules` & `risk_rule_params` over `PERSONAL` wallets (ignoring `REVERSAL` rows while preserving `REVERSED` original transfers for behavioral detection) relative to `COALESCE(p_as_of, NOW())`:
     - **`VELOCITY`:** High count of outgoing transfers within `window_minutes`.
     - **`STRUCTURING`:** Repeated outgoing transfers just under wallet/daily thresholds (`limit_fraction`) within `window_hours`.
     - **`RAPID_IN_OUT`:** High fraction (`out_fraction`) of incoming funds moved out within `window_minutes`.
  2. Uses `INSERT IGNORE INTO risk_alerts` deduplicated by `(rule_id, wallet_id, window_start)` and returns total newly inserted alert rows.

### 3.4 Reference Data, Privileges & Database Scripts

- **Reference Data (`10_reference_data.sql`):** Seeds 5 roles, 2 wallet types, 6 transaction types (`SEND_MONEY`, `SELF_TRANSFER`, `CASH_IN`, `CASH_OUT`, `FLOAT_LOAD`, `REVERSAL`), `SETTLEMENT` & `FEE_REVENUE` system accounts, default `SEND_MONEY`/`CASH_OUT` fee rules, and 3 fraud rules with parameters.
- **Least Privilege (`11_privileges.sql`):** `'sentinel_app'@'localhost'` has **only `SELECT`** on money/journal/history tables and all 3 views, plus `EXECUTE` on `sp_post_transfer`, `sp_reverse_transaction`, `sp_run_fraud_rules`, and `fn_quote_fee`. Direct writes to `ledger_entries`, `ledger_journals`, or `transactions` are rejected by MySQL privileges.
- **Demo Data & Tooling:**
  - `database/demo/90_demo_data.sql`: 6 demo accounts (`01700000000` Admin, `01700000001` Fraud Analyst, `01711111111` Customer 1, `01722222222` Customer 2, `01733333333` Agent `AG-DHK-001`, `01788888888` Auditor) + limits + initial transfers.
  - `backend/scripts/seed-users.js`: Hashes `DEMO_USER_PASSWORD` with bcrypt cost 12.
  - `backend/scripts/check-db.js`: 6-point verification (`sentinel_app`, 26 tables, `+06:00`, derived balances, `"0.00"` trial balance, rejected direct ledger write).
  - `backend/scripts/seed-synthetic-data.js`: Generates realistic multi-pattern transfers triggering fraud rules.
  - `backend/scripts/smoke.js`: End-to-end 9-step live check across health, Admin float load, temporary Auditor user, Agent cash-in, Customer wallets/send/beneficiaries, Fraud Analyst run/alerts/cases/stats, Auditor compliance/ledger/trial balance, and Admin transaction reversal + final `0.00` trial balance verification.

---

## 4. Backend Architecture (`backend/src/`)

### 4.1 Bootstrapping, Hardening & Static SPA Serving

1. **`backend/src/server.js`** builds the Express 5 app via `createApp()`, listens on `env.host:env.port` (default `127.0.0.1:3000`, `backend/.env` configures `8080`), and handles `SIGINT`/`SIGTERM` graceful pool shutdown.
2. **`backend/src/app.js`** applies hardened middleware in strict order:
   - `app.disable('x-powered-by')`
   - `helmet(...)` with CSP (`default-src 'self'`, `script-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `upgrade-insecure-requests: null` so local/tunnel HTTP works cleanly) and `hsts: env.nodeEnv === 'production'`
   - `morgan('dev' | 'combined')`
   - `express.json({ limit: '100kb' })`
   - `cookieParser()`
   - `app.use('/api', apiRoutes)` (`backend/src/routes.js`)
   - **Single-Origin SPA Hosting:** When `frontend/dist/index.html` exists, serves static assets from `frontend/dist` and falls back non-`/api` `GET` requests to `index.html` so React Router deep links work when served directly from Express
   - `notFoundHandler` (`404 NOT_FOUND`) & `errorHandler`

### 4.2 Core Configuration, TLS/SSL & Shared Libraries

- **`config/env.js` & `config/db.js`:**
  - Validates `NODE_ENV`, `PORT`, `HOST`, `DB_HOST`, `DB_PORT`, `DB_TIMEZONE`, `JWT_SECRET` (`>= 32` UTF-8 bytes), and DB TLS settings (`DB_SSL`, `DB_SSL_CA`, `DB_SSL_REJECT_UNAUTHORIZED`).
  - Defaults `DB_SSL=false` and `DB_SSL_REJECT_UNAUTHORIZED=true`; forbids `DB_SSL_REJECT_UNAUTHORIZED=false` when `NODE_ENV=production` and checks `DB_SSL_CA` file existence when provided.
  - `buildSslConfig(env)` wires `{ rejectUnauthorized, ca }` into the `mysql2/promise` pool (`connectionLimit: 10`, `supportBigNumbers: true`, `decimalNumbers: false`). Session `+06:00` time zone is applied once per physical connection via `WeakMap`.
- **`db/withTransaction.js` & `lib/`:** Unchanged core invariants — integer paisa money math (`lib/money.js`), `AppError` catalogue (`lib/errors.js` incl. `ALREADY_REVERSED`, `NOT_REVERSIBLE`, `REVERSAL_INSUFFICIENT_FUNDS`, `CASE_ALREADY_CLOSED`, `RATE_LIMITED`), JWT HS256 (`lib/jwt.js`), bcrypt cost 12 (`lib/password.js`), standardized pagination (`lib/pagination.js`), and shared Zod primitives (`lib/validation.js`).

### 4.3 Middleware Pipeline

- **`authenticate`**: Verifies `req.cookies.sentinelpay_token` JWT and loads fresh user/role/holder state via `auth.repository.findAuthUserById`. Missing or non-`ACTIVE` accounts return `401 UNAUTHENTICATED`.
- **`requireRole(...roles)`**: Enforces role-array membership (`403 FORBIDDEN`).
- **`validate(schema, source)`**: Stores Zod-cleaned data on `req.validated[source]` and returns `400 VALIDATION_ERROR` with `details: [{ field, message }]`.
- **`loginRateLimit`**: In-memory IP window (10 attempts / 15 min -> `429 RATE_LIMITED`).
- **`errorHandler`**: Maps body-parser errors (`400 VALIDATION_ERROR`), DB connectivity failures (`503 DB_UNAVAILABLE`), `AppError`, and unexpected errors (`500 INTERNAL`).

### 4.4 Module Dependency Architecture (15 Modules, 0 Violations)

Every feature under `backend/src/modules/<name>/` keeps strict `routes -> controller -> service -> repository` separation and communicates across modules exclusively via `.service.js` exports (verified with `grep` to have **0 cross-module violations**):

```text
admin.service ─────────┬──► wallets.service
                       ├──► ledger.service
                       ├──► reports.service
                       └──► audit.service
fraud.service ─────────┬──► risk-rules.service
                       └──► audit.service
agent.service ─────────┬──► wallets.service
                       └──► ledger.service
transactions.service ──┬──► wallets.service
                       └──► ledger.service
beneficiaries.service ────► wallets.service
fees.service ─────────────► audit.service
risk-rules.service ───────► audit.service
(auth.repository ◄───────── middleware/authenticate.js)
```

---

## 5. Backend Modules Summary (`backend/src/modules/`)

15 modules mounted under `/api` in `backend/src/routes.js`:
1. **`health`**: `GET /api/health` (`SELECT 1`).
2. **`auth`**: `/register`, `/login`, `/logout`, `/me` (`getMe` returns `id`, `phone`, `email`, `status`, `createdAt`, `lastLoginAt`, `roles`, `holder`).
3. **`users`** (`/api/me`): `PATCH /api/me` (`email`, `address`), `PATCH /api/me/password`.
4. **`reference`** (`/api/reference`): DB lookup tables + enums.
5. **`wallets`** (`/api/wallets`): `GET /`, `POST /` (`W`+8 digits), `GET /global-limits`, `GET /lookup`, `GET /:id`, `PATCH /:id` (rename non-`CLOSED`), `PUT /:id/self-limits`, `DELETE /:id/self-limits/:type`, `GET /:id/statement`.
6. **`beneficiaries`** (`/api/beneficiaries`): `GET /`, `POST /`, `PATCH /:id`, `DELETE /:id`.
7. **`transactions`** (`/api/transactions`): `GET /quote`, `POST /send`, `POST /self-transfer` (fee-free own-wallet transfer), `GET /`, `GET /:id`.
8. **`agent`** (`/api/agent`): `GET /dashboard`, `GET /customers/lookup`, `POST /cash-in`, `POST /cash-out`, `GET /transactions`.
9. **`ledger`** (`/api/ledger` + internal `postTransfer` & `reverseTransactionInLedger`): `GET /accounts`, `GET /trial-balance`, `GET /journals/:id` (numeric ID or `TX-` ref).
10. **`audit`** (`/api/audit-logs`): `GET /` + exported transactional `recordAudit(conn, ...)`.
11. **`reports`** (`/api/reports`): `GET /daily-volume` (max 366-day span), `GET /fee-revenue` (`ADMIN` & `AUDITOR`).
12. **`fees`** (`/api/admin/fee-rules`): `GET /`, transactional `POST /`, `PATCH /:id`, `DELETE /:id` with `FOR UPDATE` bracket/date overlap locking.
13. **`risk-rules`** (`/api/risk-rules`): `GET /`, `GET /:id/params`, `PATCH /:id`, `PUT /:id/params`.
14. **`fraud`** (`/api/fraud`): `POST /run` (`FRAUD_ANALYST`, `ADMIN`), `GET /alerts`, `GET /alerts/:id`, `PATCH /alerts/:id` (`DISMISSED` with reason or `CONFIRMED`), `GET /cases`, `POST /cases` (multi-alert attach + optional `note`), `GET /cases/:id`, `PATCH /cases/:id` (analyst reassign & `OPEN`/`INVESTIGATING` transitions), `POST /cases/:id/events`, `POST /cases/:id/close` (propagates alert resolution & writes audit/event atomically), `GET /stats` (includes `analystWorkload[*].status`).
15. **`admin`** (`/api/admin`): Shared `GET /transactions` (`ADMIN`, `AUDITOR`), plus `ADMIN`-only `GET /dashboard`, `POST /float-load`, `GET/POST /users`, `GET/PATCH /users/:id`, `PUT /users/:id/roles`, `GET /holders`, `PATCH /holders/:id/kyc`, `GET/POST /agents`, `PATCH /agents/:id`, `GET /wallets`, `PATCH /wallets/:id/status`, `GET/POST/PATCH/DELETE /wallets/:id/limits*`, `GET/PUT /global-limits*`, and `POST /transactions/:id/reverse`.
16. **`support`** (`/api/support-requests`): Customer `GET /`, `POST /`, `PATCH /:id/cancel`, and staff `GET /queue`, `PATCH /:id/resolve` (`ADMIN` all 5 types; `FRAUD_ANALYST` `FRAUD_CHECK` only).

*(See [docs/api.md](file:///home/abdul-basit/projects/cse-311/sentinelpay/docs/api.md) for full request/response schemas and frontend adapter contracts.)*

---

## 6. How Core Cross-Cutting Operations Work

### 6.1 How Money Moves & Reverses
- **Forward Transfers (`sp_post_transfer` via `ledger.service.postTransfer`):** Acquires one dedicated connection outside `withTransaction`, runs `sp_post_transfer` at `READ COMMITTED`, retries deadlocks once, maps `COMPLETED/OK` -> `201`, `DUPLICATE_REQUEST` -> `200`, or catalogue `AppError` (`400`/`422`).
- **Administrative Reversals (`sp_reverse_transaction` via `ledger.service.reverseTransactionInLedger`):** Acquires one dedicated connection, validates non-empty reason, locks the original transaction row and affected accounts, reverses principal + fee from `FEE_REVENUE`, flips the original status to `REVERSED`, logs `TRANSACTION_REVERSED` in `audit_logs`, and rolls back completely on business failure (e.g., `REVERSAL_INSUFFICIENT_FUNDS`, `ALREADY_REVERSED`, `NOT_REVERSIBLE`).

### 6.2 Fraud Rule Evaluation & Case Lifecycle
- Triggered on demand via `POST /api/fraud/run` (`FRAUD_ANALYST` or `ADMIN`, optional Dhaka `asOf`), calling `sp_run_fraud_rules` on one dedicated connection and auditing `RUN_FRAUD_RULES`.
- Alerts start `OPEN`, can be dismissed (`DISMISSED` with mandatory `3–255` char reason) or grouped into a `fraud_cases` dossier (`OPEN` -> `INVESTIGATING` -> `CLOSED` with `CONFIRMED_FRAUD | FALSE_POSITIVE | INCONCLUSIVE`), which atomically transitions linked `IN_CASE` alerts to `CONFIRMED` or `DISMISSED`.

### 6.3 Concurrency, Audit Atomicity, Precision & Time Zones
- Single-connection locking + deterministic PK lock ordering prevent deadlocks on transfers, reversals, fee rules, and wallet limits.
- Money amounts travel as 2-decimal strings (`DECIMAL` with `decimalNumbers: false` + paisa arithmetic in Node `lib/money.js`); `DB_TIMEZONE=+06:00` aligns MySQL `NOW()`/`CURDATE()` with Dhaka day boundaries.

---

## 7. Frontend Architecture & Live Integration (`frontend/`)

### 7.1 Runtime, Proxy & Auth Flow
- **Live Integration Active (`frontend/.env`):** Sets `VITE_USE_MOCK=false`. Dev server (`vite.config.js` port `5173`) proxies `/api` to `http://127.0.0.1:8080`; production serves `frontend/dist` directly from Express on port `8080`.
- **HTTP Client (`src/api/http.js`):** Sends `credentials: 'include'`. On `401`, clears `localStorage`, skips redirect when already on public routes (`/login`, `/register`, `/styleguide`) or hitting auth endpoints (`/auth/me`, `/auth/login`), and normalizes `{ error: { code, message, details } }` into `Error`.
- **Race-Safe Hooks & Lookups:** `useAsync.js` uses monotonic request IDs so stale responses never overwrite newer filter/page queries; payment/beneficiary lookups guard against input drift after async resolution.
- **Stable Modal Focus (`components/ui/Modal.jsx`):** Uses an `onCloseRef` ref for the `Escape` listener and extracts `Modal` as a top-level component so parent form state updates never remount `<input>` nodes on each keystroke.

### 7.2 Adapter Layer (`frontend/src/api/*.js`)
All 9 domain API files preserve `USE_MOCK` branches while providing live adapters translating between backend `camelCase` DTOs/queries and the frontend's `snake_case` UI models:
- `auth.js`, `wallets.js`, `beneficiaries.js`, `transactions.js`, `agent.js`, `fraud.js`, `admin.js`, `reports.js`, `reference.js`.
- `getErrorMessage(err)` (`src/lib/errors.js`) unpacks `VALIDATION_ERROR` `details[0].message` first and maps backend codes (`UNAUTHENTICATED`, `PHONE_ALREADY_REGISTERED`, `ALREADY_REVERSED`, `NOT_REVERSIBLE`, `REVERSAL_INSUFFICIENT_FUNDS`, `RATE_LIMITED`, etc.).

### 7.3 Routing, Multi-Role Navigation & Features (31 Pages + `StyleGuide`)
- **Multi-Role Navigation & Gating:** `Sidebar.jsx` merges & deduplicates navigation items across all granted roles in precedence order (`ADMIN`, `FRAUD_ANALYST`, `AUDITOR`, `AGENT`, `CUSTOMER`) without hiding non-primary role sections; `LoginPage.jsx` validates `location.state?.from` against `isPathAllowedForUser`; `routes.jsx` enforces strict role scopes (`/dashboard`, `/wallets`, `/send`, `/transactions`, `/beneficiaries` -> `CUSTOMER`; `/agent*` -> `AGENT`; `/fraud/*` -> `FRAUD_ANALYST | ADMIN`; `/admin/transactions`, `/admin/ledger`, `/admin/audit`, `/admin/reports` -> `ADMIN | AUDITOR`; `/profile` -> all authenticated roles; remaining `/admin/*` -> `ADMIN`).
- **Completed UI Reconciliation (Categories 1–3 Fixes):**
  - **Customer:** Open & rename wallets (`PATCH /wallets/:id`), fee-free own-wallet transfers (`POST /transactions/self-transfer` via `MyWalletsPage` & `SendMoneyPage` mode toggle), `W...` secondary wallet send support (`isValidWalletNo`), live KYC-tier global limits schedule (`GET /wallets/global-limits` on `MyWalletsPage`) + per-wallet personal self-limits modal (`PUT /wallets/:id/self-limits`, `DELETE /wallets/:id/self-limits/:type` on `WalletStatementPage`), `/support` customer request center + contextual request links (`TransactionReceiptPage`, `WalletStatementPage`, `MyWalletsPage`), paired date filters, statement error display + safe `0 / 0` & null-safe `AGENT_FLOAT` limit handling, and multi-role `/profile` contact (`email` + `address`) & password editing.
  - **Agent:** `floatWalletNo`-relative credit/debit & counterparty rendering on dashboard/history + `REVERSAL` type filter.
  - **Fraud:** **Run detection engine** (`POST /fraud/run` + optional `asOf`) on `AlertsListPage` (for `FRAUD_ANALYST` & `ADMIN`), `Create case` modal with optional initial `note` (`AlertsListPage` & `AlertDetailPage`), analyst-only mutating controls, `OPEN`/`INVESTIGATING` case status toggle (`CaseDetailPage`), `FRAUD_CHECK` support review queue (`/admin/support`), active-analyst filtering, and empty states (`FraudAnalyticsPage`).
  - **Admin & Auditor:** Staff/User & Agent CRUD (`Edit` agent modal on `AgentsListPage`, idempotency key on float load), dedicated `/admin/holders` KYC queue (`HoldersKycPage.jsx`), `/admin/support` support queue (`SupportQueuePage.jsx`), global KYC tier limit editor (`GET/PUT /admin/global-limits*` on `WalletsListPage`), per-wallet limit override scheduling (`effectiveFrom`/`effectiveTo` + inline End Date & Delete Future Limit `DELETE /admin/wallets/:id/limits/:type/:from`), fee rule bounds, Ledger sorted immutably & blank initial journal lookup, `UPDATE_GLOBAL_WALLET_LIMITS` & `SUPPORT_REQUEST` audit filters, and `/admin/reports` (`ReportsPage.jsx` showing `daily-volume` & `fee-revenue`).

---

## 8. Testing & Verification Infrastructure

### 8.1 Root Runner (`run-tests.sh`) & Smoke Script
- **`./run-tests.sh` (`TEST_PORT=18080`):** Runs all unit tests first, then runs every integration test sequentially against a freshly restarted `node --env-file=.env src/server.js` instance (preventing `loginRateLimit` bleed while preserving DB state across stages). Total: **22 suites** (1 unit suite + 21 integration suites).
- **`npm --prefix backend run smoke` (`backend/scripts/smoke.js`):** Fast 9-check end-to-end live verification across all roles, including reversal + `0.00` trial balance assertion.

### 8.2 Unit Tests (`backend/tests/unit/`, 17 files, 64 tests)
Built on `node:test` and `node:assert/strict`:
- Schemas & env: `test-validation`, `test-users-schemas`, `test-wallets-schemas`, `test-beneficiaries-schemas`, `test-transactions-schemas`, `test-agent-schemas`, `test-compliance-schemas`, `test-fees-risk-schemas`, `test-fraud-alerts-schemas`, `test-admin-schemas`, `test-admin-users-agents-schemas`, `test-db-ssl-env`.
- Core domain helpers: `test-money`, `test-errors`, `test-utils`, `test-ledger-outcome`, `test-wallets-ownership`.

### 8.3 Integration Tests (`backend/tests/integration/`, 18 suites)
- **Stage 2–3:** `test-authentication.sh` (incl. 6 demo roles), `test-references.sh`, `test-wallets.sh`.
- **Stage 4:** `test-transactions.sh`, `test-transactions-concurrency.test.js`.
- **Stage 5:** `test-float-load.sh`, `test-agent.sh`.
- **Stage 6:** `test-beneficiaries.sh`, `test-customer-crud.sh`.
- **Stage 7:** `test-compliance.sh`, `test-fees-and-risk-rules.sh`, `test-admin-wallets-limits.sh`, `test-admin-users-agents.sh`.
- **Stage 8 (Reversal):** `test-reversal.sh`, `test-reversal-concurrency.test.js`.
- **Stage 9 (Fraud):** `test-fraud-alerts.sh`, `test-fraud-cases.sh`.
- **Stage 10 (Hardening):** `test-hardening.sh` (`helmet` headers, `100kb` payload cap, Express SPA fallback serving).
