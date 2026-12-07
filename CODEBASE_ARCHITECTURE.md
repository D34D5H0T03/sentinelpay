# SentinelPay Codebase Architecture & Technical Report

**Generated:** 2026-12-08  
**Project Root:** `/home/abdul-basit/projects/cse-311/sentinelpay`

---

## 1. Executive Summary & Current Project Status

SentinelPay is a simulated mobile financial service (MFS) built for university database systems instruction (CSE-311). The system models core financial primitives—double-entry ledger accounting, atomic transfers, idempotency, agent liquidity (`FLOAT_LOAD`, `CASH_IN`, `CASH_OUT`), KYC-based wallet limits, role-based access control, compliance reporting, and append-only auditing—without an ORM, relying directly on MySQL 8 stored routines, triggers, views, and `mysql2/promise` parameterized SQL.

### Current Implementation State

| Layer / Milestone | Status | Summary |
|---|---|---|
| **Database Schema, Triggers, Views, Reference & Demo Data** | Implemented | 23 InnoDB tables, 14 triggers, 3 views, `fn_quote_fee`, `sp_post_transfer`, 5 roles, 5 demo accounts, strict `sentinel_app` privileges. |
| **Backend Stages 0–7 (through Slice 7D)** | Implemented & Verified | 13 Express modules live under `/api`, passing all 14 automated suites via `run-tests.sh` (52 unit tests + 13 integration suites) and 0 module-boundary violations. |
| **Backend Stage 8 (Reversal)** | Designed (`STAGE_8_REVERSAL.md`), Not Yet Implemented | `sp_reverse_transaction` and `POST /api/admin/transactions/:id/reverse` are planned in `STAGE_8_REVERSAL.md`, not yet present in `database/sql/` or `backend/src/`. |
| **Backend Stage 9 (Fraud Engine)** | Reference Data & Rule Admin Ready; Alerts/Cases Pending | `risk_rules` and `risk_rule_params` CRUD/parameter endpoints exist; `sp_run_fraud_rules`, `/api/fraud/*` alerts/cases endpoints, and synthetic generator are not yet built. |
| **Backend Stage 10 & Frontend API Switch** | Frontend Built in Mock Mode | Complete 29-screen React UI exists in `frontend/` running with `VITE_USE_MOCK=true`; `docs/api.md` documents the pending frontend-to-backend casing/path reconciliation. |

---

## 2. Repository Layout & Naming Conventions

### 2.1 Directory Tree

```text
sentinelpay/
├── CODEBASE_ARCHITECTURE.md     # This architecture report
├── README.md                    # High-level repo & frontend quickstart
├── SENTINELPAY_BUILD_PLAN.md    # Master implementation blueprint & conventions
├── STAGE_8_REVERSAL.md          # Design & draft SQL for Stage 8 transaction reversal
├── run-tests.sh                 # Root full-suite test runner (unit + restarted integration)
├── scripts.json                 # Empty placeholder file
├── docs/
│   ├── api.md                   # Frontend API contract & Section 6 reconciliation matrix
│   └── FRONTEND_NOTES.md        # Frontend architectural overview (sections 1–6)
├── backup/
│   ├── core.sql                 # Legacy monolithic SQL script (pre-split)
│   └── sql/                     # Dec 2 snapshot of database/sql/ before 09_functions.sql
├── database/
│   ├── README.md                # DB load guide, warnings, object counts
│   ├── reset.sh                 # Rebuilds DB from sql/*.sql (+ optional demo/90_demo_data.sql)
│   ├── demo/
│   │   └── 90_demo_data.sql     # 5 demo users/wallets, limits, and 5 sample transfer calls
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
│       ├── 10_reference_data.sql
│       └── 11_privileges.sql
├── backend/
│   ├── .env                     # Active local runtime environment (git-ignored)
│   ├── .env.example             # Required environment template
│   ├── package.json             # Node >=20.6, ESM ("type": "module"), Express 5 stack
│   ├── scripts/
│   │   ├── check-db.js          # 6-point DB & privilege verifier (npm run db:check)
│   │   └── seed-users.js        # Replaces placeholder demo password hashes (npm run seed:users)
│   ├── src/
│   │   ├── server.js            # HTTP listener + SIGINT/SIGTERM graceful shutdown
│   │   ├── app.js               # Express 5 app factory, middleware chain, /api mount
│   │   ├── routes.js            # Central /api router mounting all 13 feature modules
│   │   ├── config/
│   │   │   ├── env.js           # Validated, frozen configuration
│   │   │   └── db.js            # mysql2/promise pool, session timezone init, query helper
│   │   ├── db/
│   │   │   └── withTransaction.js # Single-connection transaction lifecycle helper
│   │   ├── lib/                 # Shared stateless utilities (case, constants, errors, money, etc.)
│   │   ├── middleware/          # Auth, RBAC, Zod validation, rate limiting, error handling
│   │   └── modules/             # 13 domain modules (health, auth, users, reference, wallets,
│   │                            # beneficiaries, transactions, agent, ledger, audit, reports,
│   │                            # fees, risk-rules, admin)
│   └── tests/
│       ├── unit/                # 15 node:test files (schemas, money, errors, helpers, ownership)
│       └── integration/         # 12 bash/curl/jq suites + 1 Node HTTP concurrency test
└── frontend/
    ├── .env / .env.example      # VITE_USE_MOCK=true
    ├── package.json             # React 18, Vite, Tailwind, Recharts, Lucide
    ├── vite.config.js           # Dev port 5173, /api proxy -> http://localhost:3000
    ├── tailwind.config.js       # Class-based darkMode + CSS variable color palette
    ├── FRONTEND_NOTES.md        # Architecture guide (includes dark mode Section 7)
    ├── dist/                    # Prebuilt production bundle
    └── src/
        ├── main.jsx / App.jsx / routes.jsx
        ├── api/                 # config.js, http.js, and 8 domain API wrappers
        ├── auth/                # AuthContext, ProtectedRoute, RoleGate
        ├── theme/               # ThemeContext (sentinelpay_theme + system preference)
        ├── lib/                 # constants, errors, format, money, useAsync, validators
        ├── mock/                # data.js, db.js (mutable in-memory store), delay.js
        ├── components/          # layout/ (4 files) and ui/ (21 reusable primitives) + StyleGuide
        └── features/            # auth/, customer/, agent/, fraud/, admin/, common/ pages
```

### 2.2 File & Code Naming Conventions

| Context | Pattern | Example |
|---|---|---|
| **Database SQL files** | `<two-digit-order>_<topic>.sql` | `01_identity.sql`, `09_functions.sql` |
| **SQL identifiers** | `snake_case`; constraints `chk_*`, `fk_*`, `uq_*`, `idx_*`, `trg_*`, `v_*`, `fn_*`, `sp_*` | `ledger_entries`, `trg_journal_bu`, `sp_post_transfer` |
| **Backend module files** | `<module>.<layer>.js` where layer is `routes`, `controller`, `service`, `repository`, `schemas` | `wallets.service.js`, `risk-rules.routes.js` |
| **Backend exports** | Default export for Express routers (`*.routes.js`); named exports for everything else (`camelCase` verbs/handlers) | `export default router`, `export async function postTransfer(...)` |
| **Backend tests** | `tests/unit/test-<topic>.test.js`; `tests/integration/test-<topic>.sh` (or `.test.js`) | `test-admin-schemas.test.js`, `test-transactions-concurrency.test.js` |
| **API / JS keys** | Backend JSON uses `camelCase`; constants use `UPPER_SNAKE` | `walletId`, `feeAmount`, `TXN_TYPES.SEND_MONEY` |
| **Frontend pages & components** | PascalCase `.jsx` (`*Page.jsx` under `features/<area>/`); camelCase `.js` under `api/`, `lib/`, `mock/` | `SendMoneyPage.jsx`, `StatusBadge.jsx`, `useAsync.js` |

---

## 3. Database Layer Architecture (`database/` & `backend/scripts/`)

### 3.1 Initialization & Environment Rules
- **`database/reset.sh`** executes `cat sql/*.sql | mysql -u root -p` in lexical filename order, and optionally loads `database/demo/90_demo_data.sql` when invoked with `--demo`.
- **CLI Requirement:** Triggers, functions, and procedures use `DELIMITER $$` and therefore must be loaded through the `mysql` CLI, never a Node SQL driver.
- **MySQL 8.0.16+ & Timezone:** Relies on enforced `CHECK` constraints (`MySQL 8.0.16+`) and session time zone `+06:00` (`Asia/Dhaka`) so `CURDATE()` and `NOW()` roll over daily/monthly wallet limits at Dhaka midnight instead of UTC.

### 3.2 Schema Summary (23 InnoDB Tables)

1. **Identity (`01_identity.sql`, 5 tables):**
   - `roles (role_id, role_name)` — 5 fixed roles.
   - `app_users (user_id, phone, email, password_hash, status, created_at, last_login_at)` — `chk_users_phone` enforces `^01[3-9][0-9]{8}$`; status in `ACTIVE | LOCKED | SUSPENDED`.
   - `user_roles (user_id, role_id)` — composite PK, `ON DELETE CASCADE` to both `app_users` and `roles` (the only cascading FK in the schema).
   - `account_holders (holder_id, user_id, holder_type, full_name, date_of_birth, address, kyc_status, created_at)` — 1:1 with `app_users` for `CUSTOMER` and `AGENT` accounts; `kyc_status` in `UNVERIFIED | VERIFIED | REJECTED`.
   - `agent_profiles (holder_id, agent_code, outlet_name, district, commission_rate)` — ISA subtype PK referencing `account_holders`; `commission_rate` `CHECK (BETWEEN 0 AND 1)`.
2. **Wallets (`02_wallets.sql`, 4 tables):**
   - `wallet_types (wallet_type_id, code, name, allowed_holder_type)` — `PERSONAL` (`CUSTOMER`) and `AGENT_FLOAT` (`AGENT`).
   - `wallets (wallet_id, holder_id, wallet_type_id, wallet_no, label, status, opened_at, closed_at)` — `status` in `ACTIVE | FROZEN | CLOSED`; `chk_wallets_closed` enforces `closed_at >= opened_at`.
   - `wallet_limits (wallet_id, limit_type, effective_from, max_amount, effective_to)` — weak entity with composite PK `(wallet_id, limit_type, effective_from)`, `limit_type` in `PER_TXN | DAILY | MONTHLY`.
   - `beneficiaries (beneficiary_id, owner_holder_id, beneficiary_wallet_id, nickname, created_at)` — unique `(owner_holder_id, beneficiary_wallet_id)`.
3. **Transactions & Fees (`03_transactions.sql`, 4 tables):**
   - `transaction_types (type_id, code, name)`.
   - `transactions (transaction_id, reference_no, type_id, initiated_by_user_id, idempotency_key, status, amount, fee_amount, failure_reason, reversal_of_transaction_id, created_at, completed_at)` — `uq_txn_idempotency (initiated_by_user_id, idempotency_key)`, `uq_txn_reversal (reversal_of_transaction_id)`, `chk_txn_failed` requiring non-null `failure_reason` on `FAILED`.
   - `transaction_status_history (history_id, transaction_id, from_status, to_status, changed_at, reason)` — append-only timeline populated by triggers.
   - `fee_rules (fee_rule_id, type_id, min_amount, max_amount, fee_flat, fee_percent, effective_from, effective_to)`.
4. **Double-Entry Ledger (`04_ledger.sql`, 4 tables):**
   - `ledger_accounts (ledger_account_id, account_kind, wallet_id, system_code, name, allow_negative)` — strictly `WALLET` (`wallet_id NOT NULL, system_code NULL`) or `SYSTEM` (`system_code NOT NULL, wallet_id NULL`).
   - `ledger_journals (journal_id, transaction_id, status, posted_at, description)` — 1:1 with posted money transactions; `PENDING | POSTED`.
   - `ledger_entries (entry_id, journal_id, ledger_account_id, side, amount, created_at)` — strictly positive `amount`, `DEBIT | CREDIT`.
   - `transfer_details (transaction_id, source_account_id, destination_account_id, note)` — weak entity requiring `source_account_id <> destination_account_id`.
5. **Fraud & Compliance (`05_fraud.sql`, 5 tables & `06_audit.sql`, 1 table):**
   - `risk_rules (rule_id, rule_code, description, severity, is_active)`
   - `risk_rule_params (rule_id, param_name, param_value)` — composite PK `(rule_id, param_name)`.
   - `fraud_cases (case_id, case_no, assigned_analyst_id, status, outcome, opened_at, closed_at)` — `chk_cases_closed` requires `outcome` and `closed_at` iff `status = 'CLOSED'`.
   - `risk_alerts (alert_id, rule_id, wallet_id, triggering_transaction_id, case_id, window_start, window_end, status, details, created_at)` — deduplicated via `uq_alert_dedupe (rule_id, wallet_id, window_start)`.
   - `case_events (event_id, case_id, actor_user_id, event_type, body, created_at)`
   - `audit_logs (audit_id, actor_user_id, action, entity_type, entity_id, old_values, new_values, created_at)`

### 3.3 Triggers, Views, Functions, and Procedures

**14 Triggers (`07_triggers.sql`):**
- **Ledger immutability & balance (`ledger_entries`, `ledger_journals`):** `trg_entries_bu` & `trg_entries_bd` block updates/deletes; `trg_entries_bi` permits inserts only into `'PENDING'` journals; `trg_journal_bu` freezes `'POSTED'` journals and, upon transition to `'POSTED'`, verifies `COUNT(*) >= 2` and `SUM(DEBIT) = SUM(CREDIT)`; `trg_journal_bd` blocks deletes.
- **Transaction state machine & history (`transactions`):** `trg_txn_bu` protects financial/identity fields (`amount`, `fee_amount`, `type_id`, `reference_no`, `initiated_by_user_id`, `reversal_of_transaction_id`) and limits transitions to `INITIATED -> COMPLETED|FAILED` or `COMPLETED -> REVERSED`; `trg_txn_bd` blocks deletes; `trg_txn_ai` & `trg_txn_au` insert status transitions automatically into `transaction_status_history`.
- **Entity integrity (`wallets`, `agent_profiles`, `audit_logs`):** `trg_wallets_bi` enforces holder-type compatibility (`CUSTOMER` -> `PERSONAL`, `AGENT` -> `AGENT_FLOAT`); `trg_wallets_ai` auto-creates the wallet's `ledger_accounts` row (`allow_negative = 0`); `trg_agent_bi` restricts `agent_profiles` to `AGENT` holders; `trg_audit_bu` & `trg_audit_bd` enforce append-only `audit_logs`.

**3 Views (`08_views.sql`):**
- `v_ledger_balances`: Sums `CREDIT - DEBIT` per `ledger_accounts` across `POSTED` journals only (balances are never stored as columns).
- `v_wallet_balances`: Joins `wallets`, `ledger_accounts`, and `v_ledger_balances`.
- `v_wallet_statement`: Uses window function `SUM(...) OVER (PARTITION BY e.ledger_account_id ORDER BY e.entry_id)` over `POSTED` wallet entries to produce chronological running balances.

**Stored Function `fn_quote_fee(p_type_code, p_amount)` (`09_functions.sql`):**
- Single source of truth used by both `GET /api/transactions/quote` and `sp_post_transfer`. Picks the most recent active rule (`effective_from <= CURDATE()` and `effective_to IS NULL OR >= CURDATE()`) matching `[min_amount, max_amount]` and returns `fee_flat + ROUND(p_amount * fee_percent, 2)` (or `0.00`).

**Stored Procedure `sp_post_transfer(...)` (`09_procedures.sql`):**
1. Sets `TRANSACTION ISOLATION LEVEL READ COMMITTED`.
2. Rejects `p_amount <= 0` (`INVALID_AMOUNT`) or unknown `p_type_code` (`UNKNOWN_TRANSACTION_TYPE`) before creating any transaction row.
3. Checks `transactions (initiated_by_user_id, idempotency_key)`; if already present, exits returning `p_txn_id`, original `status`, and `p_message = 'DUPLICATE_REQUEST'`.
4. Resolves source and destination `ledger_accounts` (matching `wallet_no` or `system_code`) and verifies distinct accounts (`SOURCE_NOT_FOUND`, `DESTINATION_NOT_FOUND`, `SOURCE_AND_DESTINATION_ARE_THE_SAME`).
5. Computes `v_fee = fn_quote_fee(p_type_code, p_amount)` and `v_total = p_amount + v_fee`.
6. Inserts `transactions` (`INITIATED`) and `transfer_details` in autocommit mode so any subsequent rollback leaves the failed attempt record intact.
7. Begins `START TRANSACTION`, locks both `ledger_accounts` in a single `WHERE ledger_account_id IN (v_src_acct, v_dst_acct) FOR UPDATE` statement (InnoDB primary-key scan order avoids deadlocks), verifies both wallets are `ACTIVE`, verifies `v_src_neg = 1` or `balance >= v_total` (`INSUFFICIENT_FUNDS`), enforces active `PER_TXN`, `DAILY`, and `MONTHLY` limits on wallet sources (comparing `p_amount` against `max_amount` and summing `COMPLETED` outgoing amounts from `CURDATE()` or month start), creates a `PENDING` journal, inserts balanced `DEBIT`/`CREDIT` entries (including `FEE_REVENUE` credit if `fee > 0`), posts the journal (firing `trg_journal_bu`), marks the transaction `COMPLETED`, and commits.
8. On any `SQLEXCEPTION`, the `EXIT HANDLER` rolls back ledger work, updates the `INITIATED` transaction row to `FAILED` with `failure_reason`, commits that failure status, and outputs `p_result = 'FAILED'`, `p_message = v_msg`.

### 3.4 Reference Data, Privileges & Database Scripts

- **Reference Data (`10_reference_data.sql`):** Seeds 5 roles, 2 wallet types, 5 transaction types (`SEND_MONEY`, `CASH_IN`, `CASH_OUT`, `FLOAT_LOAD`, `REVERSAL`), 2 negative-allowed system ledger accounts (`SETTLEMENT`, `FEE_REVENUE`), fee rules (`SEND_MONEY` flat `5.00` for `1..25000`; `CASH_OUT` `1.85%` for `1..50000`), and 3 fraud rules (`VELOCITY`, `STRUCTURING`, `RAPID_IN_OUT`) with parameters.
- **Least Privilege (`11_privileges.sql`):** Backend user `'sentinel_app'@'localhost'` has **only `SELECT`** on `ledger_accounts`, `ledger_journals`, `ledger_entries`, `transactions`, `transfer_details`, `transaction_status_history`, and all 3 views. Money rows can only be mutated by executing `sp_post_transfer` (definer rights).
- **Demo Data & Scripts:** `database/demo/90_demo_data.sql` seeds 5 demo accounts (`01700000000` Admin, `01700000001` Fraud Analyst, `01711111111` Customer 1, `01722222222` Customer 2, `01733333333` Agent `AG-DHK-001`) and 5 demo calls leaving trial balance `0.00`. `backend/scripts/seed-users.js` hashes `DEMO_USER_PASSWORD` with `bcrypt` cost 12 and updates the 5 placeholder hashes. `backend/scripts/check-db.js` verifies user identity (`sentinel_app`), table count (`23`), `+06:00` session timezone offset, demo wallet presence, `"0.00"` trial balance, and denial of direct `INSERT INTO ledger_entries`.

---

## 4. Backend Architecture (`backend/src/`)

### 4.1 Bootstrapping & Request Lifecycle

1. **`backend/src/server.js`** builds the Express 5 app via `createApp()`, binds to `env.host:env.port` (defaults `127.0.0.1:3000`, `backend/.env` sets `8080`), and registers `SIGINT`/`SIGTERM` handlers to close the HTTP server and drain the MySQL pool (`closePool()`).
2. **`backend/src/app.js`** applies middleware in strict order:
   - `app.disable('x-powered-by')`
   - `morgan('dev' | 'combined')`
   - `express.json({ limit: '1mb' })`
   - `cookieParser()`
   - `app.use('/api', apiRoutes)` (`backend/src/routes.js`)
   - `notFoundHandler` (`404 NOT_FOUND` for unmatched paths)
   - `errorHandler` (single centralized JSON error serializer)

### 4.2 Core Plumbing & Shared Libraries

- **`config/env.js`:** Validates and freezes environment variables at startup: `PORT`, `DB_PORT`, `DB_TIMEZONE` (`±HH:MM`, bounded to `±14:00`), `JWT_SECRET` (`>= 32` UTF-8 bytes), and database credentials.
- **`config/db.js`:** Creates a `mysql2/promise` pool (`connectionLimit: 10`, `supportBigNumbers: true`, `decimalNumbers: false` so `DECIMAL` values arrive as exact strings). Uses a `WeakMap` inside `getConnection()` to execute `SET time_zone = ?` exactly once when a physical connection is first seen; exposes `db.execute` / `db.query` wrappers that auto-release connections.
- **`db/withTransaction.js`:** Acquires a connection via `getConnection()`, runs `beginTransaction()`, passes `conn` into the callback, commits on resolve, rolls back on error (destroying the connection if rollback fails), and always releases/destroys in `finally`.
- **`lib/` utilities:**
  - `case.js`: `toCamelCase`, `mapRow`, `mapRows` for SQL-to-API key transformation.
  - `constants.js`: Frozen JS mirrors of every SQL `ENUM` and auth cookie config (`sentinelpay_token`, 3h expiry).
  - `errors.js`: `AppError` backed by `CATALOG` (HTTP codes `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`, `503`) and frozen `POST_TRANSFER_ERROR_CODES`.
  - `money.js`: Fixed-point integer paisa arithmetic (`toPaisa`, `fromPaisa`, `addMoney`, `subtractMoney`, `compareMoney`, `clampNonNegativeMoney`, `normalizeMoney`, `isPositiveMoney`). No floating-point math is performed on currency.
  - `jwt.js` & `password.js`: HS256 JWT signing/verification (`issuer: "sentinelpay"`, `audience: "sentinelpay-api"`, `sub: String(userId)`) and `bcrypt` (cost 12) with constant-time dummy hash verification when a phone does not exist.
  - `pagination.js` & `format.js`: Standardized `{ items, page, pageSize, total }` pagination (default 20, max 100) and `maskName` (`"Kabir Ahmed"` -> `"Ka*** Ah***"`).
  - `validation.js`: Shared Zod primitives (`phoneSchema`, `walletNoSchema`, `moneyInputSchema`, `idempotencyKeySchema`, `dateStringSchema`, `passwordSchema` checking 8–72 UTF-8 bytes for bcrypt safety, `positiveIdSchema`, etc.).

### 4.3 Middleware Pipeline

- **`authenticate` (`middleware/authenticate.js`):** Extracts `req.cookies.sentinelpay_token`, verifies the JWT, loads fresh user/role/holder state via `auth.repository.findAuthUserById(db, userId)`, rejects missing or non-`ACTIVE` users (`LOCKED` / `SUSPENDED` take effect immediately) with `401 UNAUTHENTICATED`, and attaches `req.user`.
- **`requireRole(...roles)` (`middleware/requireRole.js`):** Validates role names at route-registration time; returns `403 FORBIDDEN` if `req.user.roles` lacks an allowed role.
- **`validate(schema, source = "body")` (`middleware/validate.js`):** Runs `schema.safeParse(req[source])`, stores cleaned data on `req.validated[source]`, and formats Zod issues into `400 VALIDATION_ERROR` with `details: [{ field, message }]`.
- **`loginRateLimit` (`middleware/rateLimit.js`):** Caps `POST /api/auth/login` at 10 requests per 15 minutes per IP in memory (`429 RATE_LIMITED`).
- **`errorHandler` (`middleware/errorHandler.js`):** Normalizes body-parser syntax/size errors to `400 VALIDATION_ERROR`, driver/connectivity errors (`ECONNREFUSED`, `ER_ACCESS_DENIED_ERROR`, etc.) to `503 DB_UNAVAILABLE`, unhandled exceptions to `500 INTERNAL`, and emits `{ error: { code, message, details? } }`.

### 4.4 Module Dependency Architecture (Section 4.2.1 Rules)

Every feature under `backend/src/modules/<name>/` follows the four-layer pipeline:
`routes` (auth, RBAC, Zod validation) -> `controller` (HTTP params/status) -> `service` (business logic, ownership, transactions) -> `repository` (parameterized SQL taking `executor` as arg 1).

Cross-module dependencies follow two strict invariants (verified by grep to have **0 violations**):
1. No module ever imports another module's `.repository.js`, `.controller.js`, or `.routes.js`.
2. Cross-module orchestration occurs exclusively via exported `.service.js` functions, forming an acyclic downward DAG:

```text
admin.service ──────┬──► wallets.service
                    ├──► ledger.service
                    ├──► reports.service
                    └──► audit.service
agent.service ──────┼──► wallets.service
                    └──► ledger.service
transactions.service┼──► wallets.service
                    └──► ledger.service
beneficiaries.service──► wallets.service
fees.service ──────────► audit.service
risk-rules.service ────► audit.service
(auth.repository ◄────── middleware/authenticate.js)
```

---

## 5. Complete Backend Modules & API Catalogue

### `health` (`src/modules/health/`)
- `GET /api/health` (public): Pings MySQL via `SELECT 1 AS ok`; returns `200 { status: 'ok', database: 'connected' }` or `503 DB_UNAVAILABLE`.

### `auth` (`src/modules/auth/`)
- `POST /api/auth/register`: Validates `registerSchema` (includes Dhaka-timezone DOB check); hashes password outside transaction; atomically creates `app_users`, `user_roles` (`CUSTOMER`), `account_holders`, `PERSONAL` wallet (`wallet_no = phone`), and 3 default `wallet_limits` inside `withTransaction`. Duplicate phone -> `409 PHONE_ALREADY_REGISTERED`. Returns `201 { id, phone }`.
- `POST /api/auth/login`: Rate-limited (10/15m); timing-safe password check; verifies `ACTIVE`; updates `last_login_at`; sets `httpOnly`, `SameSite=Lax`, `Path=/api` JWT cookie; returns `200 { id, fullName, roles }`.
- `POST /api/auth/logout`: Clears cookie; returns `200`.
- `GET /api/auth/me` (`authenticate`): Returns `req.user` (`{ id, phone, status, roles, holder }`).

### `users` (`src/modules/users/`, mounted at `/api/me`, all authenticated roles)
- `PATCH /api/me`: Updates `email` (`app_users`) and/or `address` (`account_holders`) in `withTransaction`. Staff users without a holder record cannot set `address` (`400 VALIDATION_ERROR`). Duplicate email -> `409 CONFLICT`.
- `PATCH /api/me/password`: Verifies `currentPassword` (returns `400 VALIDATION_ERROR` with `field: "currentPassword"` on mismatch so UI does not log the user out), enforces different new password, updates `password_hash` via `bcrypt`.

### `reference` (`src/modules/reference/`, mounted at `/api/reference`, all authenticated roles)
- `GET /api/reference`: Returns database roles, wallet types, transaction types, active fee rules (`CURDATE()`), risk rules, and frozen JS enums.

### `wallets` (`src/modules/wallets/`, mounted at `/api/wallets`, authenticated)
- `GET /api/wallets` (`CUSTOMER`): Lists caller's wallets with derived balances.
- `POST /api/wallets` (`CUSTOMER`): Opens an extra `PERSONAL` wallet (`W` + 8 random digits, retrying collisions up to 5 times) with 3 default `wallet_limits`; returns `201`.
- `GET /api/wallets/lookup` (any role): Looks up wallet by `walletNo` (`404` if missing), returning `walletId`, `walletNo`, `status`, `walletType`, and masked `maskedName` (no balance/full name).
- `GET /api/wallets/:id` (`CUSTOMER`, `ADMIN`, `AUDITOR`): Returns wallet detail, derived balance, and current `PER_TXN`/`DAILY`/`MONTHLY` limit usage and remaining strings. Cross-owner customer access returns `404 NOT_FOUND`.
- `PATCH /api/wallets/:id` (`CUSTOMER`): Renames own wallet label (`422 SOURCE_WALLET_NOT_ACTIVE` if `CLOSED`).
- `GET /api/wallets/:id/statement` (`CUSTOMER`, `ADMIN`, `AUDITOR`): Paginated statement from `v_wallet_statement` enriched with journal description and counterparty (`from <= to` Dhaka dates).

### `beneficiaries` (`src/modules/beneficiaries/`, mounted at `/api/beneficiaries`, `CUSTOMER` only)
- `GET /api/beneficiaries`: Lists saved nicknames & linked wallet info for `owner_holder_id`.
- `POST /api/beneficiaries`: Validates target via `wallets.service.findWalletByNo`; rejects missing or `CLOSED` wallets with `422 DESTINATION_NOT_FOUND` (self-wallets are allowed); rejects duplicate link with `409 CONFLICT`; returns `201`.
- `PATCH /api/beneficiaries/:id` & `DELETE /api/beneficiaries/:id`: Scoped to `owner_holder_id`; missing/foreign ID returns `404`.

### `transactions` (`src/modules/transactions/`, mounted at `/api/transactions`, authenticated)
- `GET /api/transactions/quote` (any role): Calls `SELECT fn_quote_fee(?, ?)` and returns `{ type, amount, fee, total }`.
- `POST /api/transactions/send` (`CUSTOMER`): Verifies source wallet ownership (`getOwnedWallet`, `404` otherwise), then calls `ledger.service.postTransfer` (`SEND_MONEY`). Returns `201` on new `COMPLETED` transfer or `200` on idempotency replay.
- `GET /api/transactions` (`CUSTOMER`): Paginated history scoped to caller's initiated transfers or owned wallets (includes `FAILED` attempts); validates optional `walletId` ownership.
- `GET /api/transactions/:id` (`CUSTOMER`, `AGENT`, `ADMIN`, `AUDITOR`, `FRAUD_ANALYST`): Returns receipt, party details, status history, and reversal link. Permitted for `ADMIN`/`AUDITOR`, transfer parties (`initiated_by_user_id`, source holder, dest holder), or `FRAUD_ANALYST` when either party wallet has a `risk_alerts` row (`404` otherwise).

### `agent` (`src/modules/agent/`, mounted at `/api/agent`, `AGENT` only)
- `GET /api/agent/dashboard`: Returns agent's `AGENT_FLOAT` wallet, current `floatBalance`, today's Dhaka `CASH_IN`/`CASH_OUT` totals and count, and 5 recent transactions.
- `GET /api/agent/customers/lookup`: Resolves `CUSTOMER` primary wallet by `phone`, returning masked name, KYC status, `walletNo`, `walletStatus` (`404` if missing).
- `POST /api/agent/cash-in`: Resolves agent float wallet (`SOURCE_NOT_FOUND`) and customer primary `PERSONAL` wallet (`DESTINATION_NOT_FOUND`), then posts `CASH_IN` (`float -> customer`).
- `POST /api/agent/cash-out`: Resolves customer primary wallet (`SOURCE_NOT_FOUND`) and agent float wallet (`DESTINATION_NOT_FOUND`), then posts `CASH_OUT` (`customer -> float`, charging fee rule).
- `GET /api/agent/transactions`: Paginated history for agent's float wallet (`CASH_IN`, `CASH_OUT`, `FLOAT_LOAD`, `REVERSAL`).

### `ledger` (`src/modules/ledger/`, mounted at `/api/ledger`)
- **Service-only transfer execution (`postTransfer`, `callPostTransfer`):** Sole module invoking `sp_post_transfer` on one dedicated pool connection (`getConnection()`), reading OUT params on the same connection, retrying once on `ER_LOCK_DEADLOCK` (`1213`), and mapping outcomes via `interpretPostTransferOutcome`.
- **HTTP endpoints (`ADMIN`, `AUDITOR`):**
  - `GET /api/ledger/accounts`: All ledger accounts (`SYSTEM` accounts sorted first) with derived balances.
  - `GET /api/ledger/trial-balance`: Sums all balances using `addMoney`; asserts `isBalanced: trialBalance === "0.00"`.
  - `GET /api/ledger/journals/:id`: Lookup by numeric `journal_id` or `TX-...` reference; returns journal metadata, entries (`debit`/`credit`), `totalDebit`, `totalCredit`, and `isBalanced`.

### `audit` (`src/modules/audit/`, mounted at `/api/audit-logs`, `ADMIN` & `AUDITOR`)
- `GET /api/audit-logs`: Paginated audit log query supporting filters (`action`, `entityType`, `entityId`, `actorUserId`, `from`, `to`, `search`) joined with actor phone.
- Exported `recordAudit(conn, ...)` & `listLatestAuditLogs` used by mutating services.

### `reports` (`src/modules/reports/`, mounted at `/api/reports`, `ADMIN` & `AUDITOR`)
- `GET /api/reports/daily-volume`: Daily volume, fees, and counts over `COMPLETED` transactions (defaults to 14 `Asia/Dhaka` days, zero-filling missing dates, max span 366 days).
- `GET /api/reports/fee-revenue`: Fee totals and counts grouped by `transaction_types`.

### `fees` (`src/modules/fees/`, mounted at `/api/admin/fee-rules`, `ADMIN` only)
- `GET /api/admin/fee-rules`: Lists all fee brackets ordered by type, amount bracket, and date.
- `POST /api/admin/fee-rules`, `PATCH /api/admin/fee-rules/:id`, `DELETE /api/admin/fee-rules/:id`: Transactional mutations using `SELECT ... FOR UPDATE` overlap locking across `(min_amount..max_amount)` x `(effective_from..effective_to)` for the target `type_id` (`409 CONFLICT` on overlap), writing `CREATE_FEE_RULE` / `UPDATE_FEE_RULE` / `DELETE_FEE_RULE` audit rows inside the same `withTransaction`.

### `risk-rules` (`src/modules/risk-rules/`, mounted at `/api/risk-rules`)
- `GET /api/risk-rules` & `GET /api/risk-rules/:id/params` (`ADMIN`, `FRAUD_ANALYST`, `AUDITOR`): Batch-loaded rule definitions and parameter maps (`{ key: value }`).
- `PATCH /api/risk-rules/:id` & `PUT /api/risk-rules/:id/params` (`ADMIN` only): Transactional toggle/severity update and atomic `DELETE`+`INSERT` parameter map replacement (`_fraction` validated within `(0, 1]`), audited via `recordAudit(conn, ...)` (`UPDATE_RISK_RULE`, `REPLACE_RISK_RULE_PARAMS`).

### `admin` (`src/modules/admin/`, mounted at `/api/admin`)
- `GET /api/admin/transactions` (`ADMIN`, `AUDITOR`): Paginated platform-wide transactions with `type`, `status`, `from..to`, `search`.
- Remaining routes (`ADMIN` only):
  - `GET /api/admin/dashboard`: Combines live KPIs (`activeUsers`, `todayVolume`, `todayFees`, `openAlerts`), 14-day `dailyVolume`, `trialBalance`/`ledgerBalanced`, and 5 `latestAudit` rows.
  - `POST /api/admin/float-load`: Verifies target is `AGENT_FLOAT` (`422 DESTINATION_NOT_FOUND` otherwise), executes `postTransfer` (`FLOAT_LOAD` from `SETTLEMENT`), and records `FLOAT_LOAD` audit row when `!isDuplicate`.
  - Users & Roles: `GET /api/admin/users`, `GET /api/admin/users/:id` (detail + holder + agentProfile + wallets + 10 recent txns), `POST /api/admin/users` (staff roles `ADMIN | FRAUD_ANALYST | AUDITOR` only), `PATCH /api/admin/users/:id` (status change, blocks self-suspension/lock with `409`), `PUT /api/admin/users/:id/roles` (blocks removing `ADMIN` from self with `409`).
  - Holders & Agents: `GET /api/admin/holders`, `PATCH /api/admin/holders/:id/kyc`, `GET /api/admin/agents`, `POST /api/admin/agents` (atomically creates `app_users` + `AGENT` role + `VERIFIED` `AGENT` holder + `agent_profiles` + `AGENT_FLOAT` wallet via `openAgentFloatWallet`), `PATCH /api/admin/agents/:id`.
  - Wallets & Limits: `GET /api/admin/wallets`, `PATCH /api/admin/wallets/:id/status` (prevents reopening `CLOSED` wallets `409`), `GET /api/admin/wallets/:id/limits`, `POST /api/admin/wallets/:id/limits` (overlap `409`), `PATCH /api/admin/wallets/:id/limits` (set/update `effectiveTo`), `DELETE /api/admin/wallets/:id/limits/:type/:from` (future `effectiveFrom > today` only, `409` on active/past).

---

## 6. How Core Cross-Cutting Operations Work

### 6.1 How Money Moves (End-to-End)
1. **Controller / Schema:** Zod validates `amount` as a 2-decimal string (`moneyInputSchema`), `idempotencyKey` as UUID, and route inputs (`walletId`, `phone`, `walletNo`).
2. **Ownership & Party Resolution (Service):**
   - P2P (`transactions.service.sendMoney`) checks `getOwnedWallet(user, fromWalletId)` -> `404` if another customer's wallet.
   - Cash-in/out (`agent.service`) checks the logged-in agent owns an `AGENT_FLOAT` wallet and resolves the customer's first `ACTIVE` `PERSONAL` wallet by phone.
   - Float-load (`admin.service.loadFloat`) checks the destination is an `AGENT_FLOAT` wallet and uses `"SETTLEMENT"` as source.
3. **Single-Connection Procedure Execution (`ledger.service.postTransfer`):**
   - Calls `callPostTransfer` outside any `withTransaction` (because `sp_post_transfer` sets transaction isolation level and manages its own transaction).
   - Acquires 1 connection from the pool, calls `sp_post_transfer`, reads `@txn_id, @result, @message` on that exact connection (retrying once on deadlock), and releases the connection.
   - Interprets the OUT params: `201` on new `COMPLETED`, `200` on `DUPLICATE_REQUEST` (re-throwing the stored failure code if the original attempt had `FAILED`), or maps known error strings (`INSUFFICIENT_FUNDS`, `DAILY_LIMIT_EXCEEDED`, etc.) to `AppError` (`400`/`422`).
4. **Derived Balances & Statements:** No `balance` column exists anywhere; balances are dynamically summed from `POSTED` `ledger_entries` via `v_ledger_balances`, `v_wallet_balances`, and `v_wallet_statement`.

### 6.2 How Transactional Auditing Works
- **Multi-table CRUD & Admin mutations** (`registerCustomer`, `createAgent`, `fees`, `risk-rules`, `admin` user/KYC/wallet/limit actions) use `withTransaction(async (conn) => { ... })` and pass the exact same `conn` to every repository query and `recordAudit(conn, ...)` call. If anything fails, the business change and audit row roll back together.
- **Float Load exception:** Because `sp_post_transfer` owns its own database transaction, `loadFloat` records `recordAudit(null, ...)` on `db` immediately after `postTransfer` confirms `!isDuplicate`.

### 6.3 How Concurrency & Race Conditions Are Handled
- **`sp_post_transfer`** runs at `READ COMMITTED`, locks both source and destination `ledger_accounts` in a single `IN (...) FOR UPDATE` statement (deterministic PK order prevents deadlocks), and checks balance + daily/monthly limits after acquiring locks. Duplicate submissions are intercepted by `(initiated_by_user_id, idempotency_key)` uniqueness.
- **Fee & Wallet Limit Overlaps:** `createFeeRule`, `updateFeeRule`, `addWalletLimit`, and `endWalletLimit` run inside `withTransaction` using `FOR UPDATE` range queries so concurrent rule edits cannot create overlapping effective windows.

### 6.4 How Precision & Time Zones Stay Consistent
- Money inputs/outputs are strictly decimal strings (`"1200.00"`); MySQL returns `DECIMAL` as strings (`decimalNumbers: false`); intermediate Node arithmetic converts to integer paisa (`lib/money.js`).
- `DB_TIMEZONE` (`+06:00`) is applied both to the `mysql2` pool config and via per-connection `SET time_zone = ?` inside `getConnection()`, while `DATE` columns use `DATE_FORMAT(..., '%Y-%m-%d')` so daily resets and calendar filters never shift across UTC midnight.

---

## 7. Frontend Architecture (`frontend/`) & API Reconciliation (`docs/api.md`)

### 7.1 Frontend Stack & UI Structure
- **Stack:** React 18, React Router v6, Tailwind CSS (with custom semantic tokens and `class`-based dark mode in `ThemeContext.jsx`), `@fontsource/ibm-plex-sans`, `lucide-react`, and `recharts`.
- **Vite Proxy (`vite.config.js`):** Serves on `localhost:5173` and proxies `/api` to `http://localhost:3000`.
- **Entry & Providers (`main.jsx` -> `App.jsx` -> `routes.jsx`):** Wraps `BrowserRouter`, `ThemeProvider`, `AuthProvider`, and `ToastProvider`. `AuthProvider` bootstraps session state via `GET /api/auth/me`.
- **Access Control:** `ProtectedRoute` enforces role-array overlap (`CUSTOMER`, `AGENT`, `FRAUD_ANALYST`, `ADMIN`, `AUDITOR`); `RoleGate` conditionally toggles buttons/sections (`Reverse` button gated to `ADMIN`). `AppShell` renders role-specific navigation (`Sidebar`) based on `user.roles[0]` and a user header (`Topbar`).
- **Pages (29 screens under `src/features/`):** Covers Auth (`LoginPage`, `RegisterPage`, `DemoAccounts`), Customer (8 screens: Dashboard, My Wallets, Wallet Statement, 3-step Send Money, History, Receipt, Beneficiaries, Profile), Agent (4 screens: Dashboard, Cash In, Cash Out, History), Fraud Analyst (5 screens: Alerts List/Detail, Cases List/Detail, Analytics), Admin/Auditor (10 screens: Overview, Users, User Detail, Agents, Wallets/Limits, Fee Rules, Risk Rules, All Transactions & Reversal modal, Ledger & Trial Balance, Audit Log), plus `NotFoundPage` and `StyleGuide`.

### 7.2 Mock Mode vs. Real Backend (`src/api/`)
- Controlled by `VITE_USE_MOCK` (`frontend/.env` currently sets `VITE_USE_MOCK=true`, evaluated in `src/api/config.js` as `!== 'false'`).
- Each module in `src/api/{auth,wallets,transactions,beneficiaries,agent,fraud,admin,reference}.js` switches between:
  - **Mock:** Stateful in-memory database (`src/mock/db.js`, seeded from `src/mock/data.js`, persisted user ID in `localStorage`) with artificial 250–500ms latency (`src/mock/delay.js`).
  - **Live:** `request(method, path, body)` in `src/api/http.js` (`fetch('/api...', { credentials: 'include' })`). On `401`, clears `localStorage` and redirects to `/login`.

### 7.3 Pending Integration Differences (Stage 10 Reconciliation)
As catalogued in `docs/api.md` Section 6, switching `VITE_USE_MOCK=false` will require reconciling intentional differences created when the mock frontend was built ahead of the backend:
- **Key Casing:** Frontend UI reads mostly `snake_case` keys (`wallet_no`, `transaction_id`, `kyc_status`), whereas backend Stage 2–7 emits `camelCase` (`walletNo`, `transactionId`, `kycStatus`).
- **Route/Method Divergences:** e.g., `POST /wallets/open` vs `POST /wallets`, `PUT /beneficiaries/:id` vs `PATCH /beneficiaries/:id`, `POST /transactions/quote` vs `GET /transactions/quote`, `GET /agent/customer-lookup` & `/agent/history` vs `/agent/customers/lookup` & `/agent/transactions`, `POST /admin/staff` vs `POST /admin/users`, `/admin/kyc/:holderId` vs `/admin/holders/:id/kyc`, `GET/PATCH/PUT /admin/risk-rules*` vs `/risk-rules*`, `/admin/ledger/*` vs `/ledger/*`, and `/admin/audit` vs `/audit-logs`.
- **Payload & Validation Differences:** Search param `?search=` vs `?q=`; registration payload field names (`name`/`date_of_birth` 6+ chars vs `fullName`/`dateOfBirth` 8+ chars); missing `idempotencyKey` on UI float-load; `quote.total_debit` vs `quote.total`; `UserDetailPage` passing `user_id` into KYC update instead of `holder_id`; and stubbed sections in `ProfilePage.jsx` (simulated timeout updates), `CashOutPage.jsx` (hardcoded 1.85% fee), and `CaseDetailPage.jsx` (hardcoded analyst dropdown).
- **Auth Boot Redirect:** `http.js` redirects to `/login` on any `401`, which collides with `AuthContext` calling `/api/auth/me` on `/register` or `/styleguide` unless gated.

---

## 8. Testing & Verification Infrastructure

### 8.1 Root Runner (`run-tests.sh`)
Run from the project root (`./run-tests.sh` or `TEST_PORT=19080 ./run-tests.sh`):
1. **Phase 1 (Unit):** Executes `node --test tests/unit/*.test.js` inside `backend/`.
2. **Phase 2 (Integration):** Enumerates `backend/tests/integration/test-*.{sh,test.js}` in sorted order. For **each** test file, starts a fresh `node --env-file=.env src/server.js` instance on `TEST_PORT` (default `18080`, waiting for `/api/health`), passes `API_BASE_URL`, streams all test output to stdout, and cleanly terminates the server before the next suite—clearing in-memory `loginRateLimit` windows between suites while preserving database continuity.
3. Prints a pass/fail and duration summary table across all 14 suites.

### 8.2 Unit Tests (`backend/tests/unit/`, 15 files, 52 tests)
Uses Node's built-in `node:test` and `node:assert/strict` (zero extra test dependencies):
- Schema validation suites: `test-validation.test.js`, `test-users-schemas.test.js`, `test-wallets-schemas.test.js`, `test-beneficiaries-schemas.test.js`, `test-transactions-schemas.test.js`, `test-agent-schemas.test.js`, `test-compliance-schemas.test.js`, `test-fees-risk-schemas.test.js`, `test-admin-schemas.test.js`, `test-admin-users-agents-schemas.test.js`.
- Core logic suites: `test-money.test.js`, `test-errors.test.js`, `test-utils.test.js`, `test-ledger-outcome.test.js`, `test-wallets-ownership.test.js`.

### 8.3 Integration Tests (`backend/tests/integration/`, 13 suites)
Runs live HTTP requests (`curl` + `jq` or Node `fetch`) against the Express server and MySQL:
- **Stage 2–3:** `test-authentication.sh` (registration, login, cookies, 5 demo accounts, rate limit `429`), `test-references.sh`, `test-wallets.sh` (balances, limits, statement running balance, masked lookup, `404` isolation).
- **Stage 4:** `test-transactions.sh` (quotes, limits, frozen wallets, failures, idempotency, receipts, trial balance), `test-transactions-concurrency.test.js` (parallel sends verifying single winner and 4 DB ledger invariants).
- **Stage 5:** `test-float-load.sh`, `test-agent.sh` (full float -> cash-in -> send -> cash-out storyline).
- **Stage 6:** `test-beneficiaries.sh`, `test-customer-crud.sh` (open extra wallet, rename, profile edit, password change).
- **Stage 7:** `test-compliance.sh` (ledger accounts, trial balance, journals, audit logs, reports), `test-fees-and-risk-rules.sh` (2D bracket overlap locks, risk parameter replacement), `test-admin-wallets-limits.sh` (freeze/close lifecycle, limit overlaps/ending/deletion), `test-admin-users-agents.sh` (staff CRUD, self-lock guards, KYC, atomic agent provisioning + rollback, dashboard, auditor transactions).
