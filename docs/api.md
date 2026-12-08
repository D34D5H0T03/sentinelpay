# SentinelPay Frontend ↔ Backend API Contract (`docs/api.md`)

**Updated:** 2026-12-08  
**Sources:** `backend/src/routes.js`, `backend/src/modules/*`, `frontend/src/api/*`, `frontend/src/lib/*`, `frontend/src/routes.jsx`

> **Purpose:** This document defines the live HTTP contract between the Express 5 backend (`/api/*`, `camelCase` JSON) and the React frontend (`frontend/src/api/*`, which adapts responses into `snake_case` UI models and serializes `camelCase` requests when `VITE_USE_MOCK=false`).

---

## 1. Transport, Auth Cookie & Client Conventions

- **Base URL & Proxy:**
  - Frontend calls relative `/api/...` paths via `request(method, path, body)` in `frontend/src/api/http.js`.
  - Development (`frontend/vite.config.js`): Vite listens on `:5173` and proxies `/api` -> `http://127.0.0.1:8080`.
  - Single-origin / Production (`backend/src/app.js`): Express listens on `:8080` (via `backend/.env`), mounts `/api`, and serves `frontend/dist` with SPA `GET` fallback.
- **Mock Toggle (`frontend/src/api/config.js`):** Controlled by `VITE_USE_MOCK` (`!== 'false'`). Active `frontend/.env` sets `VITE_USE_MOCK=false`; mock mode (`src/mock/db.js`) remains available as an offline fallback across all API wrappers.
- **Session Cookie (`sentinelpay_token`):**
  - `POST /api/auth/login` sets an `httpOnly`, `SameSite=Lax`, `Path=/api` JWT cookie (`secure: env.nodeEnv === 'production'`, 3-hour TTL).
  - Every frontend `fetch` sends `credentials: 'include'`, `Accept: application/json`, and `Content-Type: application/json` when a JSON body is present.
- **`401 UNAUTHENTICATED` Redirect Rule (`http.js`):**
  - Clears `localStorage.removeItem('sentinelpay_session')`.
  - Redirects to `/login` unless the user is on a public route (`/login`, `/register`, `/styleguide`) or calling `/auth/me` or `/auth/login` (preventing redirect loops when `AuthProvider` bootstraps session state on public pages).

---

## 2. Global Data, Money, Date, Pagination & Error Rules

### 2.1 Key Casing & Adapter Pattern
- **Express Backend:** Emits and expects strict **`camelCase`** JSON (`userId`, `walletNo`, `feeAmount`, `kycStatus`, `alertIds`, `effectiveFrom`, etc.), with Zod `.strict()` validation rejecting unexpected keys (`400 VALIDATION_ERROR`).
- **Frontend API Layer (`src/api/*.js`):** Translates form fields into exact backend `camelCase` bodies/queries before calling `request()`, and adapts `camelCase` responses into uniform `snake_case` UI objects so mock mode and live mode share identical component props.

### 2.2 Money Values & Numeric Rates
- Monetary amounts are transmitted and stored as **2-decimal strings** (e.g. `"1200.00"`, `"0.00"`, `"-5000.00"`) corresponding to MySQL `DECIMAL(15,2)`. Both layers compute arithmetic in integer paisa (`1 Taka = 100 Paisa`).
- Rate decimals (`feePercent`, `commissionRate`) are transmitted as decimal strings matching backend bounds (`feePercent`: `0..1`, up to 5 decimals; `commissionRate`: `0..1`, up to 4 decimals).
- Chart helper fields (`daily_volume[i].volume`, `reports.days[i].volume`) are parsed to JS numbers by the frontend adapter for Recharts.

### 2.3 Dates & Time Zones
- Timestamps are UTC ISO-8601 strings formatted in `Asia/Dhaka` (`+06:00`) by the frontend (`src/lib/format.js`).
- Calendar dates (`dateOfBirth`, `from`, `to`, `effectiveFrom`, `effectiveTo`) use `YYYY-MM-DD` strings bounded by Dhaka date (`getDhakaToday()`).

### 2.4 Pagination & Idempotency
- **Paginated envelope:** `{ "items": [...], "page": 1, "pageSize": 10, "total": 42 }` (`page >= 1`, `pageSize` 1–100, backend default 20).
- **Unpaginated array endpoints:** `GET /api/wallets`, `GET /api/beneficiaries`, `GET /api/admin/agents`, `GET /api/admin/wallets/:id/limits`, `GET /api/admin/fee-rules`, `GET /api/risk-rules`, `GET /api/ledger/accounts`.
- **Idempotency keys:** `POST /api/transactions/send`, `POST /api/agent/cash-in`, `POST /api/agent/cash-out`, and `POST /api/admin/float-load` require UUID `idempotencyKey` generated in a `useRef` and regenerated only when inputs change or a request errors. Replays return HTTP `200` with the original transaction.

### 2.5 Error Envelope & Code Mapping (`backend/src/lib/errors.js` ↔ `frontend/src/lib/errors.js`)
Backend errors always serialize as:
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid.",
    "details": [{ "field": "amount", "message": "Enter a valid amount greater than zero." }]
  }
}
```
`getErrorMessage(err)` prioritizes `err.details[0].message` when `err.code === 'VALIDATION_ERROR'`, then maps `err.code` via `ERROR_MESSAGES`, falling back to `err.message`.

| Code | HTTP | Meaning |
|---|---|---|
| `VALIDATION_ERROR`, `INVALID_AMOUNT`, `UNKNOWN_TRANSACTION_TYPE` | `400` | Schema/input validation or field-level password mismatch |
| `UNAUTHENTICATED` | `401` | Missing/invalid/expired cookie, bad login, or non-`ACTIVE` user |
| `FORBIDDEN` | `403` | Authenticated user lacks required role |
| `NOT_FOUND` | `404` | Missing resource or cross-owner isolation (returns 404, not 403) |
| `PHONE_ALREADY_REGISTERED`, `CONFLICT`, `CASE_ALREADY_CLOSED`, `ALREADY_REVERSED` | `409` | Duplicate phone/email/agent/beneficiary, self-lock/role removal, closed case, overlap, or already reversed |
| `INSUFFICIENT_FUNDS`, `PER_TRANSACTION_LIMIT_EXCEEDED`, `DAILY_LIMIT_EXCEEDED`, `MONTHLY_LIMIT_EXCEEDED`, `SOURCE_WALLET_NOT_ACTIVE`, `DESTINATION_WALLET_NOT_ACTIVE`, `SOURCE_NOT_FOUND`, `DESTINATION_NOT_FOUND`, `SOURCE_AND_DESTINATION_ARE_THE_SAME`, `NOT_REVERSIBLE`, `REVERSAL_INSUFFICIENT_FUNDS` | `422` | Ledger, balance, limit, wallet-status, or reversal business rejection |
| `RATE_LIMITED` | `429` | Login attempt limit exceeded (10/15m per IP) |
| `INTERNAL` / `DB_UNAVAILABLE` | `500` / `503` | Unexpected error or MySQL connectivity issue |

---

## 3. Enumerations (`backend/src/lib/constants.js` ↔ `frontend/src/lib/constants.js`)

- **Roles:** `CUSTOMER`, `AGENT`, `FRAUD_ANALYST`, `ADMIN`, `AUDITOR`
- **User Statuses:** `ACTIVE`, `LOCKED`, `SUSPENDED`
- **Holder Types:** `CUSTOMER`, `AGENT`
- **KYC Statuses:** `UNVERIFIED`, `VERIFIED`, `REJECTED`
- **Wallet Types / Statuses / Limits:** `PERSONAL | AGENT_FLOAT` / `ACTIVE | FROZEN | CLOSED` / `PER_TXN | DAILY | MONTHLY`
- **Transaction Types / Statuses:** `SEND_MONEY | SELF_TRANSFER | CASH_IN | CASH_OUT | FLOAT_LOAD | REVERSAL` / `INITIATED | COMPLETED | FAILED | REVERSED`
- **Risk Rules / Severities / Alert Statuses:** `VELOCITY | STRUCTURING | RAPID_IN_OUT` / `LOW | MEDIUM | HIGH` / `OPEN | IN_CASE | DISMISSED | CONFIRMED`
- **Fraud Case Statuses / Outcomes:** `OPEN | INVESTIGATING | CLOSED` / `CONFIRMED_FRAUD | FALSE_POSITIVE | INCONCLUSIVE`

---

## 4. Endpoint Contracts by Domain

### 4.1 Health (`health.routes.js`)
- **`GET /api/health`** *(Public)* -> `200 { "status": "ok", "database": "connected" }` or `503 DB_UNAVAILABLE`.

---

### 4.2 Auth & Self Profile (`src/api/auth.js`, `auth.routes.js`, `users.routes.js`)

| Method & Path | Access | Request Body | Backend Response -> Frontend Adapted Fields |
|---|---|---|---|
| `POST /api/auth/register` | Public | `{ fullName, phone, dateOfBirth, address, password }` (`fullName` 2–100, `address` 2–255, `dateOfBirth <= Dhaka today`, `password` 8–72 UTF-8 bytes) | `201 { id, phone }` |
| `POST /api/auth/login` | Public (rate-limited) | `{ phone, password }` | Sets cookie; returns `200 { id, fullName, roles }`; frontend then calls `GET /auth/me` |
| `POST /api/auth/logout` | Any | None | Clears cookie; `200 { message }` |
| `GET /api/auth/me` | Authenticated | None | Backend: `{ id, phone, email, status, createdAt, lastLoginAt, roles, holder: { id, type, fullName, dateOfBirth, address, kycStatus } \| null }` -> UI: `{ user_id, id, phone, email, status, roles, name, holder_id, holder_type, date_of_birth, address, kyc_status, created_at, last_login_at, holder }` |
| `PATCH /api/me` | Authenticated | `{ address?, email? }` (at least one; blank `email` coerced to `null`; staff without `holder` cannot send `address`) | Backend: updated `/auth/me` DTO -> UI adapted auth user |
| `PATCH /api/me/password` | Authenticated | `{ currentPassword, newPassword }` (`newPassword` 8–72 bytes & distinct) | `200 { message }` (`400 VALIDATION_ERROR` on wrong `currentPassword`) |

---

### 4.3 Reference (`src/api/reference.js`, `reference.routes.js`)
- **`GET /api/reference`** *(Authenticated)* -> `{ roles, walletTypes, transactionTypes, feeRules, riskRules, enums }`.

---

### 4.4 Wallets (`src/api/wallets.js`, `wallets.routes.js`)

| Method & Path | Access | Query / Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `GET /api/wallets` | `CUSTOMER` | — | **Array** of `{ walletId, holderId, walletNo, label, status, walletType, openedAt, closedAt, balance }` -> UI `snake_case` keys |
| `POST /api/wallets` | `CUSTOMER` | `{ label }` (1–50 chars) | `201` created wallet summary (`W` + 8 digits, `"0.00"` balance; inherits global KYC-tier limits) |
| `PATCH /api/wallets/:id` | `CUSTOMER` | `{ label }` (1–50 chars; non-`CLOSED`) | `200` updated wallet summary (`422 SOURCE_WALLET_NOT_ACTIVE` if `CLOSED`) |
| `GET /api/wallets/global-limits` | Authenticated | — | `200 { UNVERIFIED, VERIFIED, REJECTED }` -> `{ [tier]: { per_txn, daily, monthly, updated_at } }` |
| `GET /api/wallets/lookup` | Authenticated | `?walletNo=` (`^[A-Za-z0-9-]{5,30}$`) | `200 { walletId, walletNo, status, walletType, maskedName }` -> UI `{ wallet_id, wallet_no, status, wallet_type, masked_name }` |
| `GET /api/wallets/:id` | `CUSTOMER` (own), `ADMIN`, `AUDITOR` | — | `200` wallet + `limits: { perTxn, daily, monthly }` (`null` on `AGENT_FLOAT` unless overridden; each band includes `max`, `remaining`, `used?`, `globalMax`, `adminMax`, `selfMax`, `ceilingMax`), `holder: { fullName, phone, kycStatus }` -> UI `limits: { per_txn, daily, monthly }`, `holder: { name, phone, kyc_status }` |
| `PUT /api/wallets/:id/self-limits` | `CUSTOMER` (own non-`CLOSED` `PERSONAL`) | `{ perTxn?, daily?, monthly? }` (money > 0 or `null`/empty to clear; must be `<= ceiling` and `perTxn <= daily <= monthly`) | `200` updated wallet detail (`getWallet`) |
| `DELETE /api/wallets/:id/self-limits/:type` | `CUSTOMER` (own non-`CLOSED` `PERSONAL`) | `type` in `PER_TXN \| DAILY \| MONTHLY` | `200` clears personal cap for `:type` and returns updated wallet detail |
| `GET /api/wallets/:id/statement` | `CUSTOMER` (own), `ADMIN`, `AUDITOR` | `?from=&to=&page=&pageSize=` (`from <= to`) | Paginated items: `{ entryId, transactionId, postedAt, referenceNo, txnType, description, side, amount, debit, credit, counterparty, runningBalance }` -> UI `snake_case` statement rows |

---

### 4.5 Beneficiaries (`src/api/beneficiaries.js`, `beneficiaries.routes.js`)

| Method & Path | Access | Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `GET /api/beneficiaries` | `CUSTOMER` | — | **Array** of `{ beneficiaryId, ownerHolderId, walletId, walletNo, walletStatus, walletType, nickname, holderName, createdAt }` -> UI `snake_case` |
| `POST /api/beneficiaries` | `CUSTOMER` | `{ nickname, walletNo }` | `201` adapted beneficiary (`422 DESTINATION_NOT_FOUND` if missing/closed, `409 CONFLICT` on duplicate) |
| `PATCH /api/beneficiaries/:id` | `CUSTOMER` | `{ nickname }` | `200` adapted beneficiary (`404` if missing/not owned) |
| `DELETE /api/beneficiaries/:id` | `CUSTOMER` | — | `200 { deleted: true }` (`404` if missing/not owned) |

---

### 4.6 Transactions (`src/api/transactions.js`, `transactions.routes.js`)

| Method & Path | Access | Query / Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `GET /api/transactions/quote` | Authenticated | `?type=&amount=` | `200 { type, amount, fee, total }` -> UI `{ type, amount, fee, total_debit }` |
| `POST /api/transactions/send` | `CUSTOMER` | `{ fromWalletId, toWalletNo, amount, note?, idempotencyKey }` | `201` (or `200` replay) transaction DTO -> UI `adaptTransaction` (`transaction_id`, `reference_no`, `type_code`, `fee_amount`, `source_ref`, `dest_ref`, ...) |
| `POST /api/transactions/self-transfer` | `CUSTOMER` | `{ fromWalletId, toWalletId, amount, note?, idempotencyKey }` (`fromWalletId !== toWalletId`; both owned by caller; fee `0.00`, limit-exempt) | `201` (or `200` replay) adapted transaction DTO (`type_code: "SELF_TRANSFER"`, `fee_amount: "0.00"`) |
| `GET /api/transactions` | `CUSTOMER` | `?walletId=&type=&status=&from=&to=&search=&page=&pageSize=` (`search <= 40`, `from <= to`) | Paginated adapted transaction list |
| `GET /api/transactions/:id` | `CUSTOMER` (party), `AGENT` (party), `ADMIN`, `AUDITOR`, `FRAUD_ANALYST` (alert-linked) | — | Detail DTO + `sourceHolder`, `destHolder`, `history: [{ historyId, fromStatus, toStatus, reason, changedAt }]`, `reversalTransaction: { transactionId, referenceNo } \| null` -> UI receipt object + formatted timeline `history` |

---

### 4.7 Agent (`src/api/agent.js`, `agent.routes.js`)

| Method & Path | Access | Query / Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `GET /api/agent/dashboard` | `AGENT` | — | `{ floatWallet, floatBalance, todayCashIn, todayCashOut, todayTxnCount, recentTransactions }` -> UI `{ float_wallet, float_balance, today_cash_in, today_cash_out, today_txn_count, recent_transactions }` |
| `GET /api/agent/customers/lookup` | `AGENT` | `?phone=` | `{ phone, maskedName, kycStatus, walletNo, walletStatus }` -> UI `{ phone, name, masked_name, kyc_status, wallet_no, wallet_status }` |
| `POST /api/agent/cash-in` | `AGENT` | `{ phone, amount, idempotencyKey }` | `201`/`200` transaction DTO; UI also queries `/agent/dashboard` to populate `float_after` |
| `POST /api/agent/cash-out` | `AGENT` | `{ phone, amount, idempotencyKey }` | `201`/`200` transaction DTO (fee charged via `fn_quote_fee`); UI populates `float_after` via `/agent/dashboard` |
| `GET /api/agent/transactions` | `AGENT` | `?type=&status=&from=&to=&search=&page=&pageSize=` (`type`: `CASH_IN \| CASH_OUT \| FLOAT_LOAD \| REVERSAL`) | Paginated adapted agent transaction list |

---

### 4.8 Fraud Alerts, Cases & Analytics (`src/api/fraud.js`, `fraud.routes.js`)

| Method & Path | Access | Query / Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `POST /api/fraud/run` | `FRAUD_ANALYST`, `ADMIN` | `{ asOf? }` (`ISO-8601` or `YYYY-MM-DD HH:mm:ss`) | `200 { alertsCreated, asOf }` -> UI `{ alerts_created, as_of }` |
| `GET /api/fraud/alerts` | `FRAUD_ANALYST`, `ADMIN` | `?status=&rule=&severity=&from=&to=&search=&page=&pageSize=` | Paginated `{ alertId, ruleId, ruleCode, ruleDescription, severity, walletId, walletNo, triggeringTransactionId, caseId, caseNo, windowStart, windowEnd, status, details, createdAt }` -> UI `snake_case` alerts |
| `GET /api/fraud/alerts/:id` | `FRAUD_ANALYST`, `ADMIN` | — | Alert + `ruleParams`, `wallet: { walletId, walletNo, status, balance, holderName, holderPhone, kycStatus }`, `windowTransactions` -> UI `snake_case` alert detail |
| `PATCH /api/fraud/alerts/:id` | `FRAUD_ANALYST` | `{ status, reason? }` (`DISMISSED` requires `reason` 3–255; `CONFIRMED`) | Updated alert |
| `GET /api/fraud/cases` | `FRAUD_ANALYST`, `ADMIN` | `?status=&outcome=&assignedAnalystId=&search=&page=&pageSize=` | Paginated `{ caseId, caseNo, assignedAnalystId, assignedAnalystPhone, assignedAnalystName, status, outcome, openedAt, closedAt, alertIds, alertCount, note }` -> UI `snake_case` cases |
| `POST /api/fraud/cases` | `FRAUD_ANALYST` | `{ alertIds, note? }` (`alertIds` 1–50 positive ints, `note` 2–1000 chars) | `201` adapted case detail |
| `GET /api/fraud/cases/:id` | `FRAUD_ANALYST`, `ADMIN` | — | Case summary + `alerts`, `events: [{ eventId, eventType, actorName, actorPhone, body, createdAt }]` -> UI `adaptCaseDetail` |
| `PATCH /api/fraud/cases/:id` | `FRAUD_ANALYST` | `{ assignedAnalystId?, status? }` (`status`: `OPEN \| INVESTIGATING`) | `200` adapted case detail |
| `POST /api/fraud/cases/:id/events` | `FRAUD_ANALYST` | `{ body }` (`2–2000` chars) | `201` created event |
| `POST /api/fraud/cases/:id/close` | `FRAUD_ANALYST` | `{ outcome, note? }` (`note` 2–1000 chars) | `200` adapted closed case detail (linked `IN_CASE` alerts resolved atomically) |
| `GET /api/fraud/stats` | `FRAUD_ANALYST`, `ADMIN` | — | `{ alertsByRule, alertsPerDay, falsePositiveRate, analystWorkload: [{ userId, name, email, status, openCases, closedCases }] }` -> UI `{ alerts_by_rule, alerts_per_day, false_positive_rate, open_cases_per_analyst }` |

---

### 4.9 Admin, Fee Rules, Risk Rules, Ledger, Audit & Reports (`src/api/admin.js`, `src/api/reports.js`)

| Domain & Endpoint | Access | Query / Body | Response / UI Adapter Behavior |
|---|---|---|---|
| `GET /api/admin/dashboard` | `ADMIN` | — | `{ stats: { activeUsers, todayVolume, todayFees, openAlerts }, dailyVolume, ledgerBalanced, trialBalance, latestAudit }` -> UI `snake_case` + numeric `volume` for chart |
| `GET /api/admin/users` | `ADMIN` | `?role=&status=&search=&page=&pageSize=` | Paginated `adaptAdminUserSummary` list |
| `GET /api/admin/users/:id` | `ADMIN` | — | User + `holder`, `agentProfile`, `wallets`, `recentTransactions` -> UI merged user detail |
| `POST /api/admin/users` | `ADMIN` | `{ phone, email?, password, roles }` (staff roles only) | `201` adapted user summary |
| `PATCH /api/admin/users/:id` | `ADMIN` | `{ status }` | `200` (`409` on self lock/suspend) |
| `PUT /api/admin/users/:id/roles` | `ADMIN` | `{ roles }` | `200` (`409` on removing own `ADMIN` role) |
| `GET /api/admin/holders` | `ADMIN` | `?kycStatus=&holderType=&search=&page=&pageSize=` | Paginated `adaptAdminHolder` list (`holder_id`, `user_id`, `holder_type`, `name`, `kyc_status`, `user_status`, ...) |
| `PATCH /api/admin/holders/:id/kyc` | `ADMIN` | `{ kycStatus }` | `200` updated holder (`id` is `holderId`) |
| `GET /api/admin/agents` | `ADMIN` | — | **Array** of agents with `holderId`, `userId`, `agentProfile`, `walletId`, `walletNo`, `walletStatus`, `balance` |
| `POST /api/admin/agents` | `ADMIN` | `{ fullName, phone, email?, dateOfBirth, address, password, agentCode, outletName, district, commissionRate }` | `201` created agent & `AGENT_FLOAT` wallet |
| `PATCH /api/admin/agents/:id` | `ADMIN` | `{ outletName?, district?, commissionRate? }` | `200` updated agent (`id` is `holderId`) |
| `POST /api/admin/float-load` | `ADMIN` | `{ agentWalletNo, amount, idempotencyKey }` | `201`/`200` float load transaction (`SETTLEMENT` -> float) |
| `GET /api/admin/wallets` | `ADMIN` | `?status=&walletType=&search=&page=&pageSize=` | Paginated `adaptAdminWallet` list |
| `PATCH /api/admin/wallets/:id/status` | `ADMIN` | `{ status }` | `200` (`409` if reopening `CLOSED`) |
| `GET /api/admin/wallets/:id/limits` | `ADMIN` | — | **Array** of `adaptWalletLimit` (`wallet_id`, `limit_type`, `max_amount`, `effective_from`, `effective_to`) |
| `POST /api/admin/wallets/:id/limits` | `ADMIN` | `{ limitType, maxAmount, effectiveFrom, effectiveTo? }` | `201` adapted limit (`409` on overlap) |
| `PATCH /api/admin/wallets/:id/limits` | `ADMIN` | `{ limitType, effectiveFrom, effectiveTo? }` | `200` adapted limit |
| `DELETE /api/admin/wallets/:id/limits/:type/:from` | `ADMIN` | — | `200` deletes unstarted future limit (`effectiveFrom > CURDATE()`; `409` otherwise) |
| `GET /api/admin/global-limits` | `ADMIN` | — | `200 { UNVERIFIED, VERIFIED, REJECTED }` -> `{ [tier]: { per_txn, daily, monthly, updated_at } }` |
| `PUT /api/admin/global-limits/:kycStatus` | `ADMIN` | `{ perTxn, daily, monthly }` (`kycStatus` in `UNVERIFIED \| VERIFIED \| REJECTED`; `0 < perTxn <= daily <= monthly`) | `200 { kycStatus, perTxn, daily, monthly, updatedAt }` (`UPDATE_GLOBAL_WALLET_LIMITS` audit log) |
| `GET /api/admin/fee-rules` | `ADMIN` | — | **Array** of `adaptFeeRule` |
| `POST /api/admin/fee-rules` | `ADMIN` | `{ typeCode, minAmount, maxAmount, feeFlat, feePercent, effectiveFrom, effectiveTo? }` (`typeCode` excludes `SELF_TRANSFER` and `REVERSAL`) | `201` adapted fee rule (`409` on bracket/date overlap) |
| `PATCH /api/admin/fee-rules/:id` | `ADMIN` | Same optional fields | `200` adapted fee rule |
| `DELETE /api/admin/fee-rules/:id` | `ADMIN` | — | `200 { deleted: true }` |
| `GET /api/risk-rules` | `ADMIN`, `FRAUD_ANALYST`, `AUDITOR` | — | **Array** of `adaptRiskRule` (`rule_id`, `rule_code`, `description`, `severity`, `is_active`, `params`) |
| `PATCH /api/risk-rules/:id` | `ADMIN` | `{ isActive?, severity? }` | `200` adapted risk rule |
| `GET /api/risk-rules/:id/params` | `ADMIN`, `FRAUD_ANALYST`, `AUDITOR` | — | `{ [paramName]: paramValue }` |
| `PUT /api/risk-rules/:id/params` | `ADMIN` | `{ params }` | `200` updated parameter map |
| `GET /api/admin/transactions` | `ADMIN`, `AUDITOR` | `?type=&status=&from=&to=&search=&page=&pageSize=` | Paginated `adaptAdminTransaction` list |
| `POST /api/admin/transactions/:id/reverse` | `ADMIN` | `{ reason }` (`5–255` chars) | `201 { reversalTransactionId, referenceNo, originalTransactionId, originalStatus, amount, feeRefunded, createdAt }` -> UI mapped reversal receipt |
| `GET /api/ledger/accounts` | `ADMIN`, `AUDITOR` | — | **Array** of adapted ledger accounts |
| `GET /api/ledger/trial-balance` | `ADMIN`, `AUDITOR` | — | `{ accounts, trialBalance, isBalanced }` -> UI `{ accounts, trial_balance, is_balanced }` |
| `GET /api/ledger/journals/:reference` | `ADMIN`, `AUDITOR` | `reference` (`journalId` or `TX-...`) | Journal header + `entries` (`debit`/`credit`) + `totalDebit`, `totalCredit`, `isBalanced` -> UI `snake_case` journal |
| `GET /api/audit-logs` | `ADMIN`, `AUDITOR` | `?action=&entityType=&entityId=&actorUserId=&from=&to=&search=&page=&pageSize=` | Paginated `adaptAuditLog` list |
| `GET /api/reports/daily-volume` | `ADMIN`, `AUDITOR` | `?from=&to=` (max 366-day span) | `{ from, to, summary: { totalCount, totalVolume, totalFees }, days }` -> UI `{ from, to, summary, days }` (`volume`, `fees` numbers + formatted totals) |
| `GET /api/reports/fee-revenue` | `ADMIN`, `AUDITOR` | `?from=&to=` | `{ from, to, totalFeeRevenue, byType }` -> UI `{ from, to, total_fee_revenue, by_type }` |

---

### 4.10 Support Requests (`src/api/support.js`, `support.routes.js`)

| Method & Path | Access | Query / Body | Backend Response -> Frontend Adapted Shape |
|---|---|---|---|
| `GET /api/support-requests` | `CUSTOMER` | `?status=&requestType=&page=&pageSize=` | Paginated `adaptSupportRequest` (`request_id`, `request_no`, `request_type`, `status`, `reason`, `resolution_note`, linked IDs/refs) |
| `POST /api/support-requests` | `CUSTOMER` | `{ requestType, reason, walletId?, transactionId?, limitType?, requestedAmount? }` | `201` created support request (`409` on duplicate `OPEN` request for same target) |
| `PATCH /api/support-requests/:id/cancel` | `CUSTOMER` | — | `200` cancelled support request (`409` if not `OPEN`) |
| `GET /api/support-requests/queue` | `ADMIN`, `FRAUD_ANALYST` | `?status=&requestType=&search=&page=&pageSize=` | Paginated queue (`FRAUD_ANALYST` filtered strictly to `FRAUD_CHECK`) |
| `PATCH /api/support-requests/:id/resolve` | `ADMIN`, `FRAUD_ANALYST` | `{ decision: "APPROVED" \| "REJECTED", resolutionNote, executeAction?, effectiveTo? }` | `200` resolved request (when `executeAction=true`, runs KYC verification, wallet unfreeze, limit override, fraud case creation, or `sp_reverse_transaction`) |

---

## 5. Frontend Route Access Matrix (`frontend/src/routes.jsx`)

| Route Scope | Allowed Roles | Sidebar Visibility |
|---|---|---|
| `/dashboard`, `/wallets`, `/send`, `/transactions`, `/beneficiaries`, `/support` | `CUSTOMER` | `CUSTOMER` |
| `/wallets/:id` | `CUSTOMER`, `ADMIN`, `AUDITOR` | Linked from My Wallets & Admin Wallets |
| `/transactions/:id` | All 5 roles (`CUSTOMER`, `AGENT`, `FRAUD_ANALYST`, `ADMIN`, `AUDITOR`) | Linked from tables & alert windows |
| `/profile` | All 5 authenticated roles | Topbar user menu (+ `CUSTOMER` sidebar) |
| `/agent`, `/agent/cash-in`, `/agent/cash-out`, `/agent/history` | `AGENT` | `AGENT` |
| `/fraud/alerts`, `/fraud/alerts/:id`, `/fraud/cases`, `/fraud/cases/:id`, `/fraud/analytics` | `FRAUD_ANALYST`, `ADMIN` | `FRAUD_ANALYST` (mutations gated to `FRAUD_ANALYST` except `/fraud/run`) |
| `/admin/support` | `ADMIN`, `FRAUD_ANALYST` | `ADMIN`, `FRAUD_ANALYST` (`FRAUD_ANALYST` scoped to `FRAUD_CHECK`) |
| `/admin`, `/admin/users`, `/admin/users/:id`, `/admin/holders`, `/admin/agents`, `/admin/wallets`, `/admin/fees`, `/admin/risk-rules` | `ADMIN` | `ADMIN` |
| `/admin/transactions`, `/admin/ledger`, `/admin/reports`, `/admin/audit` | `ADMIN`, `AUDITOR` | `ADMIN`, `AUDITOR` (`Reverse` action gated to `ADMIN`) |

---

## 6. Integration Reconciliation Summary

All discrepancies previously listed in the pre-integration reconciliation matrix have been resolved:
1. **Path & Method Alignment:** `src/api/*.js` targets exact Express paths (`POST /wallets`, `GET /wallets/global-limits`, `PUT /wallets/:id/self-limits`, `DELETE /wallets/:id/self-limits/:type`, `PATCH /beneficiaries/:id`, `GET /transactions/quote`, `GET /agent/customers/lookup`, `GET /agent/transactions`, `POST /fraud/run`, `GET/POST /support-requests`, `PATCH /support-requests/:id/cancel`, `GET /support-requests/queue`, `PATCH /support-requests/:id/resolve`, `PATCH /admin/users/:id`, `PUT /admin/users/:id/roles`, `POST /admin/users`, `PATCH /admin/holders/:id/kyc`, `GET /admin/global-limits`, `PUT /admin/global-limits/:kycStatus`, `PATCH /admin/wallets/:id/limits`, `DELETE /admin/wallets/:id/limits/:type/:from`, `PATCH /admin/fee-rules/:id`, `/risk-rules*`, `/ledger/*`, `/audit-logs`, `/reports/*`).
2. **DTO Translation & Validation:** Live adapters handle `camelCase` <-> `snake_case`, send `holder_id` for KYC/agent edits, pass `idempotencyKey` on float loads, unpack `VALIDATION_ERROR` details via `getErrorMessage`, and align client bounds (`password` UTF-8 bytes, Dhaka `dateOfBirth`, `W...` wallet numbers, `from <= to`, 366-day report spans).
3. **Previously Stubbed / Unwired Flows:** `ProfilePage.jsx` (`PATCH /me` + `PATCH /me/password`), `CashOutPage.jsx` (`GET /transactions/quote`), `CaseDetailPage.jsx` (live analyst list from `/fraud/stats` + `INVESTIGATING` transition), `MyWalletsPage.jsx` (wallet rename), `AgentsListPage.jsx` (edit agent), `WalletsListPage.jsx` (limit dates + delete future limits), `HoldersKycPage.jsx`, and `ReportsPage.jsx` are all wired to live backend endpoints.
