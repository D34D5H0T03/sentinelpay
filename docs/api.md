# SentinelPay Frontend API Contract & Conventions (`docs/api.md`)

> **Purpose:** This document captures the exact HTTP API rules, endpoints, request payloads, response shapes, enumerations, and error codes that the implemented React frontend (`frontend/src/`) expects, based directly on `frontend/src/api/*`, `frontend/src/mock/db.js`, `frontend/src/lib/*`, and `frontend/src/features/*`.
>
> It also includes a **Contract Reconciliation & Mismatch Matrix** comparing the implemented frontend against the **Project Build Plan** (Section 4) and existing Stage 2 backend auth code (`backend/src/modules/auth/`), so backend and frontend alignment decisions can be made cleanly before integration (`VITE_USE_MOCK=false`).

---

## 1. Transport, Base URL, and HTTP Client Rules

Source: `frontend/src/api/http.js`, `frontend/src/api/config.js`, `frontend/vite.config.js`

- **Base URL:** All API calls use relative `/api/...` paths (`BASE_URL = '/api'`).
  - In development, Vite (`port 5173`) proxies `/api` to `http://localhost:3000` (`changeOrigin: true`).
  - In production, Express serves `frontend/dist/` on the same origin.
- **Mock Toggle:** Controlled by `VITE_USE_MOCK` (`import.meta.env.VITE_USE_MOCK !== 'false'`). Setting `VITE_USE_MOCK=false` in `frontend/.env.local` switches all `src/api/*` calls to `request(method, path, body)`.
- **Credentials & Cookies:** Every `fetch` request sets `credentials: 'include'`. Authentication relies on an `httpOnly` cookie rather than `Authorization` headers or `localStorage` tokens.
- **Headers:**
  - Always sends `Accept: application/json`.
  - Sets `Content-Type: application/json` only when `body !== null && body !== undefined`.
- **Response Parsing:** `res.json().catch(() => null)` — all non-empty responses must be valid JSON.
- **401 Unauthorized Handling (`http.js`):**
  - Any `401` response clears `localStorage.removeItem('sentinelpay_session')`, redirects via `window.location.href = '/login'` if `window.location.pathname !== '/login'`, and throws `Error('Unauthorized')` with `err.code = 'UNAUTHORIZED'`.
  - **Integration Note:** Because `AuthProvider` (`frontend/src/auth/AuthContext.jsx`) calls `GET /api/auth/me` immediately on app mount (including on `/register` and `/styleguide`), returning `401` from `/api/auth/me` when unauthenticated will trigger a redirect to `/login` even if the user navigated directly to `/register`.

---

## 2. Global Data & Formatting Conventions

### 2.1 Key Casing (Critical Observation)
While the backend build plan specifies `camelCase` JSON keys everywhere, the **currently implemented frontend** (`frontend/src/mock/db.js` and `frontend/src/features/**`) operates as follows:
- **Response Payloads:** Almost exclusively **`snake_case`** matching SQL column names (`user_id`, `wallet_no`, `created_at`, `reference_no`, `type_code`, etc.), with a few exceptions (`pageSize` in pagination, `falsePositives` / `fpRate` in `fraud.stats()`, and `id`/`title`/`description`/`timestamp` in timeline items).
- **Request Payloads & Query Params:** Mixed `camelCase` (`fromWalletId`, `toWalletNo`, `idempotencyKey`, `walletNo`, `pageSize`, `alertIds`, `assignedAnalystId`, `agentWalletNo`) and `snake_case` (`date_of_birth`, `limit_type`, `max_amount`, `effective_from`, `type_code`, `min_amount`, `max_amount`, `fee_flat`, `fee_percent`, `effective_to`, `agent_code`, `outlet_name`, `commission_rate`, `is_active`, `entity_type`).
- See **Section 6** for the complete list of casing and path differences to reconcile during backend integration.

### 2.2 Money Values (`frontend/src/lib/money.js`, `frontend/src/lib/format.js`)
- All monetary amounts are **two-decimal strings** (e.g., `"1200.00"`, `"0.00"`, `"-100000.00"`), corresponding to SQL `DECIMAL(15,2)`.
- Arithmetic in the frontend uses integer paisa (`1 Taka = 100 Paisa`) via `toPaisa` / `fromPaisa`.
- **Two exceptions where numeric/decimal rates appear:**
  1. `GET /api/admin/dashboard` -> `daily_volume[i].volume`: JavaScript `number` (consumed directly by Recharts `<LineChart>`).
  2. Fee & commission rates: `fee_percent` (e.g., `0.01850` for 1.85%) and `commission_rate` (e.g., `0.0040` for 0.40%), parsed via `parseFloat`.

### 2.3 Timestamps & Dates
- **Timestamps:** ISO-8601 UTC strings (e.g., `"2026-11-20T08:32:00.000Z"`). The frontend formats them in `Asia/Dhaka` using `Intl.DateTimeFormat`.
- **Calendar Dates & Filter Bounds:** `"YYYY-MM-DD"` strings (e.g., `date_of_birth`, `from`, `to`, `effective_from`, `effective_to`).

### 2.4 Pagination Envelope
Paginated list endpoints expect:
```json
{
  "items": [],
  "page": 1,
  "pageSize": 10,
  "total": 42
}
```
- The frontend sends `page` (1-indexed) and `pageSize` (typically `10`, or `5` on `CustomerDashboardPage`).
- Several list endpoints do **not** use the pagination wrapper and expect a raw JSON array (`[...]`) instead: `GET /api/wallets`, `GET /api/beneficiaries`, `GET /api/admin/agents`, `GET /api/admin/wallets/:walletId/limits`, `GET /api/admin/fee-rules`, `GET /api/admin/risk-rules`, and `GET /api/admin/ledger/accounts`.

### 2.5 Idempotency Keys
Every customer send, agent cash-in, and agent cash-out form generates `crypto.randomUUID()` once in a `useRef` for the lifetime of that submission (`idempotencyKey`). Repeating a request with the same `idempotencyKey` must return the original transaction without moving money again. *(Note: `admin.loadFloat` does not currently send an `idempotencyKey` from the UI.)*

### 2.6 Error Envelope & Frontend Error Codes (`frontend/src/lib/errors.js`)
Error responses are expected in the shape:
```json
{
  "error": {
    "code": "INSUFFICIENT_FUNDS",
    "message": "Not enough balance in this wallet."
  }
}
```
Note that `http.js` attaches `errPayload.code` and `errPayload.message` to the thrown `Error` (it currently ignores `errPayload.details`).

`getErrorMessage(err)` maps `err.code` to user-facing messages for these known codes (falling back to `err.message` for any unmapped code):

| Error Code | Frontend Mapped Message | Notes / Alignment |
|---|---|---|
| `INSUFFICIENT_FUNDS` | Not enough balance in this wallet. Add money or send a smaller amount. | Business (422) |
| `PER_TRANSACTION_LIMIT_EXCEEDED` | This amount exceeds the per-transaction limit for this wallet. | Business (422) |
| `DAILY_LIMIT_EXCEEDED` | This transfer exceeds the remaining daily limit for this wallet. | Business (422) |
| `MONTHLY_LIMIT_EXCEEDED` | This transfer exceeds the remaining monthly limit for this wallet. | Business (422) |
| `SOURCE_WALLET_NOT_ACTIVE` | The source wallet is not active. | Business (422) |
| `DESTINATION_WALLET_NOT_ACTIVE` | The recipient wallet is not active. | Business (422) |
| `DESTINATION_NOT_FOUND` | Recipient wallet not found. Check the wallet number and try again. | 404 / 422 |
| `SOURCE_AND_DESTINATION_ARE_THE_SAME` | Source and destination wallets must be different. | Business (422) |
| `INVALID_AMOUNT` | Enter a valid amount greater than zero. | 400 |
| `SOURCE_NOT_FOUND` | Source wallet or account could not be found. | 422 |
| `UNKNOWN_TRANSACTION_TYPE` | Unsupported transaction type. | 400 / 422 |
| `UNAUTHORIZED` | You must be signed in to perform this action. | Backend uses `UNAUTHENTICATED` (401) |
| `FORBIDDEN` | You do not have permission to perform this action. | 403 |
| `USER_NOT_FOUND` | No user found with the provided credentials. | 404 |
| `INVALID_CREDENTIALS` | Incorrect phone number or password. | Backend returns `UNAUTHENTICATED` |
| `PHONE_ALREADY_EXISTS` | An account with this phone number already exists. | Backend uses `PHONE_ALREADY_REGISTERED` (409) |
| `WALLET_ALREADY_EXISTS` | A wallet with this identifier already exists. | 409 |
| `TRANSACTION_ALREADY_REVERSED` | This transaction has already been reversed. | 409 / 422 |
| `CASE_ALREADY_CLOSED` | This case has already been closed. | 409 / 422 |

*(Also thrown by mock handlers without entries in `ERROR_MESSAGES`: `USER_NOT_ACTIVE`, `WALLET_NOT_FOUND`, `NOT_FOUND`.)*

---

## 3. Enumerations & Validation Rules

Source: `frontend/src/lib/constants.js`, `frontend/src/lib/validators.js`

- **Roles (`ROLES`):** `CUSTOMER`, `AGENT`, `FRAUD_ANALYST`, `ADMIN`, `AUDITOR`
  - Role homes: `/dashboard` (`CUSTOMER`), `/agent` (`AGENT`), `/fraud/alerts` (`FRAUD_ANALYST`), `/admin` (`ADMIN`), `/admin/ledger` (`AUDITOR`).
- **Transaction Types (`TRANSACTION_TYPES`):** `SEND_MONEY`, `CASH_IN`, `CASH_OUT`, `FLOAT_LOAD`, `REVERSAL`
- **Transaction Statuses (`TRANSACTION_STATUSES`):** `INITIATED`, `COMPLETED`, `FAILED`, `REVERSED`
- **Wallet Statuses (`WALLET_STATUSES`):** `ACTIVE`, `FROZEN`, `CLOSED`
- **KYC Statuses (`KYC_STATUSES`):** `UNVERIFIED`, `VERIFIED`, `REJECTED`
- **Limit Types (`LIMIT_TYPES`):** `PER_TXN`, `DAILY`, `MONTHLY`
- **Risk Severities (`RISK_SEVERITIES`):** `LOW`, `MEDIUM`, `HIGH`
- **Risk Rules (`RISK_RULES`):** `VELOCITY`, `STRUCTURING`, `RAPID_IN_OUT`
- **Alert Statuses (`ALERT_STATUSES`):** `OPEN`, `IN_CASE`, `DISMISSED`, `CONFIRMED`
- **Case Statuses (`CASE_STATUSES`):** `OPEN`, `INVESTIGATING`, `CLOSED`
- **Case Outcomes (`CASE_OUTCOMES`):** `CONFIRMED_FRAUD`, `FALSE_POSITIVE`, `INCONCLUSIVE`
- **Client Validators:**
  - Phone: `/^01[3-9]\d{8}$/` (11-digit Bangladeshi mobile number).
  - Amount: `/^\d+(\.\d{1,2})?$/` with `toPaisa(amount) > 0`.
  - Registration password (frontend): minimum 6 characters *(Backend `auth.schemas.js` enforces 8–72 UTF-8 bytes)*.

---

## 4. Endpoint Contracts by Domain

### 4.1 Auth (`src/api/auth.js`)

| Method & Path | Caller | Request Payload | Expected Response |
|---|---|---|---|
| `POST /api/auth/login` | `LoginPage` | `{ "phone": "01711111111", "password": "..." }` | User object (see below) + sets httpOnly cookie |
| `POST /api/auth/register` | `RegisterPage` | `{ "name": "...", "phone": "017...", "date_of_birth": "1999-04-12", "address": "...", "password": "..." }` | `201` (UI only checks for non-error) |
| `POST /api/auth/logout` | `Topbar` | None | `{ "success": true }` (or message) + clears cookie |
| `GET /api/auth/me` | `AuthContext`, `ProfilePage` | None | User object (see below) |

**User object fields read by UI (`Topbar.jsx`, `AuthContext.jsx`, `ProtectedRoute.jsx`, `ProfilePage.jsx`):**
```json
{
  "user_id": 3,
  "phone": "01711111111",
  "email": "kabir.ahmed@example.com",
  "name": "Kabir Ahmed",
  "roles": ["CUSTOMER"],
  "status": "ACTIVE",
  "date_of_birth": "1999-04-12",
  "address": "House 14, Road 5, Mirpur-10, Dhaka",
  "kyc_status": "VERIFIED",
  "created_at": "2026-10-22T04:10:00Z",
  "last_login_at": "2026-11-20T11:20:00Z"
}
```
> **Note on `ProfilePage.jsx`:** Address updates and password changes are currently simulated with `setTimeout` inside `ProfilePage.jsx`; there are no `PATCH /api/me` or `PATCH /api/me/password` calls wired in `src/api/auth.js` yet.

---

### 4.2 Reference (`src/api/reference.js`)

- **`GET /api/reference`**
  - Response: `{ "roles": [...], "fee_rules": [...], "risk_rules": [...] }` *(Defined in `api/reference.js`; not currently invoked by any page.)*

---

### 4.3 Wallets (`src/api/wallets.js`)

1. **`GET /api/wallets`** *(Customer)*
   - Returns **array** (not paginated):
   ```json
   [
     {
       "wallet_id": 1,
       "user_id": 3,
       "wallet_no": "01711111111",
       "label": "Main",
       "status": "ACTIVE",
       "wallet_type": "PERSONAL",
       "opened_at": "2026-10-22T04:10:00Z",
       "balance": "3795.00"
     }
   ]
   ```

2. **`GET /api/wallets/:id`** *(Customer / Admin / Auditor)*
   - Returns wallet detail with computed limit usage:
   ```json
   {
     "wallet_id": 1,
     "user_id": 3,
     "wallet_no": "01711111111",
     "label": "Main",
     "status": "ACTIVE",
     "wallet_type": "PERSONAL",
     "opened_at": "2026-10-22T04:10:00Z",
     "balance": "3795.00",
     "limits": {
       "per_txn": { "max": "25000.00", "remaining": "25000.00" },
       "daily": { "max": "50000.00", "used": "1200.00", "remaining": "48800.00" },
       "monthly": { "max": "200000.00", "used": "1200.00", "remaining": "198800.00" }
     },
     "holder": {
       "name": "Kabir Ahmed",
       "phone": "01711111111",
       "kyc_status": "VERIFIED"
     }
   }
   ```

3. **`GET /api/wallets/:id/statement?from=&to=&page=&pageSize=`**
   - Query params: `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `page`, `pageSize`.
   - Returns paginated `{ items, page, pageSize, total }`, sorted newest first, where each item is:
   ```json
   {
     "entry_id": 5,
     "posted_at": "2026-10-25T12:15:00Z",
     "reference_no": "TX-DEMO-003",
     "transaction_id": 3,
     "txn_type": "SEND_MONEY",
     "description": "SEND_MONEY Rent share",
     "side": "DEBIT",
     "debit": "1200.00",
     "credit": null,
     "counterparty": "01722222222",
     "running_balance": "3800.00"
   }
   ```

4. **`GET /api/wallets/lookup?walletNo=...`**
   - Returns:
   ```json
   {
     "wallet_id": 3,
     "wallet_no": "01722222222",
     "status": "ACTIVE",
     "holder_name": "Nusrat Jahan",
     "masked_name": "Nu*** Ja***"
   }
   ```
   *(The UI displays `masked_name`.)*

5. **`POST /api/wallets/open`**
   - Request: `{ "label": "Emergency Savings" }`
   - Response: created wallet object with `"balance": "0.00"`.

---

### 4.4 Beneficiaries (`src/api/beneficiaries.js`)

| Method & Path | Request Body | Expected Response |
|---|---|---|
| `GET /api/beneficiaries` | — | **Array** of `{ beneficiary_id, owner_user_id, wallet_no, nickname, holder_name, created_at }` |
| `POST /api/beneficiaries` | `{ "nickname": "...", "walletNo": "01722222222" }` | Created beneficiary object |
| `PUT /api/beneficiaries/:id` | `{ "nickname": "..." }` | Updated beneficiary object |
| `DELETE /api/beneficiaries/:id` | — | `{ "success": true }` |

---

### 4.5 Transactions (`src/api/transactions.js`)

1. **`POST /api/transactions/quote`**
   - Request: `{ "type": "SEND_MONEY", "amount": "1200.00" }`
   - Response (`SendMoneyPage.jsx` reads `fee` and `total_debit`):
   ```json
   {
     "type": "SEND_MONEY",
     "amount": "1200.00",
     "fee": "5.00",
     "total_debit": "1205.00"
   }
   ```

2. **`POST /api/transactions/send`**
   - Request:
   ```json
   {
     "fromWalletId": "1",
     "toWalletNo": "01722222222",
     "amount": "1200.00",
     "note": "Rent share",
     "idempotencyKey": "uuid-v4"
   }
   ```
   *(Note: `fromWalletId` may arrive as a string from `<Select>` value.)*
   - Response (`SendMoneyPage.jsx` reads `transaction_id`, `reference_no`, `amount`, `fee_amount`):
   ```json
   {
     "transaction_id": 3,
     "reference_no": "TX-DEMO-003",
     "type_code": "SEND_MONEY",
     "initiated_by_user_id": 3,
     "idempotency_key": "uuid-v4",
     "status": "COMPLETED",
     "amount": "1200.00",
     "fee_amount": "5.00",
     "failure_reason": null,
     "reversal_of_transaction_id": null,
     "created_at": "2026-10-25T12:15:00Z",
     "completed_at": "2026-10-25T12:15:00Z"
   }
   ```

3. **`GET /api/transactions?walletId=&type=&status=&from=&to=&search=&page=&pageSize=`**
   - Returns paginated `{ items, page, pageSize, total }`.
   - Each item includes transaction fields plus `source_ref`, `dest_ref`, `note`.

4. **`GET /api/transactions/:id`**
   - Returns transaction fields plus party names, timeline `history`, and `reversal_transaction`:
   ```json
   {
     "transaction_id": 3,
     "reference_no": "TX-DEMO-003",
     "type_code": "SEND_MONEY",
     "status": "COMPLETED",
     "amount": "1200.00",
     "fee_amount": "5.00",
     "failure_reason": null,
     "source_ref": "01711111111",
     "source_holder": "Kabir Ahmed",
     "dest_ref": "01722222222",
     "dest_holder": "Nusrat Jahan",
     "note": "Rent share",
     "created_at": "2026-10-25T12:15:00Z",
     "completed_at": "2026-10-25T12:15:00Z",
     "history": [
       {
         "id": 1,
         "title": "Status: COMPLETED",
         "description": "Transaction posted successfully",
         "timestamp": "2026-10-25T12:15:00Z"
       }
     ],
     "reversal_transaction": null
   }
   ```
   *(If `status === "REVERSED"` or `type_code === "REVERSAL"`, `reversal_transaction` is `{ "transaction_id": 99, "reference_no": "TX-REV-..." }`.)*

---

### 4.6 Agent (`src/api/agent.js`)

1. **`GET /api/agent/dashboard`**
   - Response:
   ```json
   {
     "float_wallet": { "wallet_id": 7, "wallet_no": "AG-DHK-001", "label": "Float", "status": "ACTIVE", "wallet_type": "AGENT_FLOAT" },
     "float_balance": "95000.00",
     "today_cash_in": "5000.00",
     "today_cash_out": "0.00",
     "today_txn_count": 1,
     "recent_transactions": [ { "transaction_id": 2, "reference_no": "TX-DEMO-002", "type_code": "CASH_IN", "source_ref": "AG-DHK-001", "dest_ref": "01711111111", "amount": "5000.00", "status": "COMPLETED", "created_at": "..." } ]
   }
   ```

2. **`GET /api/agent/customer-lookup?phone=...`**
   - Response:
   ```json
   {
     "user_id": 3,
     "phone": "01711111111",
     "name": "Kabir Ahmed",
     "kyc_status": "VERIFIED",
     "wallet_no": "01711111111",
     "wallet_status": "ACTIVE",
     "wallet_id": 1,
     "balance": "3795.00"
   }
   ```

3. **`POST /api/agent/cash-in`** and **`POST /api/agent/cash-out`**
   - Request: `{ "phone": "01711111111", "amount": "5000.00", "idempotencyKey": "uuid-v4" }`
   - Response: transaction object plus:
   ```json
   {
     "transaction_id": 12,
     "reference_no": "TX-...",
     "amount": "5000.00",
     "fee_amount": "0.00",
     "status": "COMPLETED",
     "float_after": "90000.00",
     "customer_name": "Kabir Ahmed",
     "customer_phone": "01711111111"
   }
   ```

4. **`GET /api/agent/history?type=&status=&from=&to=&page=&pageSize=`**
   - Returns paginated `{ items, page, pageSize, total }` of transactions involving the agent's float wallet (with `source_ref`, `dest_ref`, `fee_amount`, `note`).

---

### 4.7 Fraud Analyst (`src/api/fraud.js`)

1. **`GET /api/fraud/alerts?status=&rule=&severity=&from=&to=&page=&pageSize=`**
   - Returns paginated `{ items, page, pageSize, total }`.
   - Item fields: `alert_id`, `rule_id`, `rule_code`, `severity`, `wallet_id`, `wallet_no`, `window_start`, `window_end`, `status`, `case_id`, `details`, `created_at`.

2. **`GET /api/fraud/alerts/:id`**
   - Returns alert fields plus:
   ```json
   {
     "rule_description": "Too many outgoing transfers in a short window",
     "rule_params": { "window_minutes": "10", "max_transfers": "5" },
     "wallet": {
       "wallet_id": 1,
       "wallet_no": "01711111111",
       "status": "ACTIVE",
       "balance": "3795.00",
       "holder_name": "Kabir Ahmed",
       "holder_phone": "01711111111",
       "kyc_status": "VERIFIED"
     },
     "window_transactions": [
       { "transaction_id": 10, "reference_no": "...", "type_code": "SEND_MONEY", "source_ref": "...", "dest_ref": "...", "amount": "500.00", "status": "COMPLETED", "created_at": "..." }
     ]
   }
   ```

3. **`PATCH /api/fraud/alerts/:id`**
   - Request: `{ "status": "DISMISSED", "reason": "..." }`

4. **`GET /api/fraud/cases?status=&outcome=&page=&pageSize=`**
   - Returns paginated `{ items, page, pageSize, total }`.
   - Item fields: `case_id`, `case_no`, `assigned_analyst_id`, `assigned_analyst_name`, `status`, `outcome`, `opened_at`, `closed_at`, `alert_ids`, `alert_count`, `note`.

5. **`POST /api/fraud/cases`**
   - Request: `{ "alertIds": [7, 10] }`
   - Response: `{ "case_id": 5, "case_no": "CASE-2026-005", ... }`

6. **`GET /api/fraud/cases/:id`**
   - Returns case fields plus `assigned_analyst_name`, `alerts` (array of alert objects), and `events`:
   ```json
   "events": [
     {
       "id": 8,
       "title": "ASSIGNED: Farhana Yasmin",
       "description": "Investigating structuring alert...",
       "timestamp": "2026-11-19T07:30:00Z",
       "actor": "Farhana Yasmin"
     }
   ]
   ```

7. **`PATCH /api/fraud/cases/:id`**
   - Request: `{ "assignedAnalystId": 2, "status": "INVESTIGATING" }` *(both fields optional)*

8. **`POST /api/fraud/cases/:id/events`**
   - Request: `{ "body": "Cross-checked KYC documentation." }`

9. **`POST /api/fraud/cases/:id/close`**
   - Request: `{ "outcome": "CONFIRMED_FRAUD", "note": "..." }`

10. **`GET /api/fraud/stats`**
    - Response consumed by `FraudAnalyticsPage.jsx`:
    ```json
    {
      "alerts_by_rule": [{ "name": "Velocity", "code": "VELOCITY", "count": 4 }],
      "alerts_per_day": [{ "date": "11-20", "alerts": 3 }],
      "false_positive_rate": [{ "rule": "Velocity check", "total": 4, "falsePositives": 1, "fpRate": "25.0%" }],
      "open_cases_per_analyst": [{ "analyst_id": 2, "name": "Farhana Yasmin", "email": "analyst@sentinelpay.test", "open_cases": 1, "closed_cases": 3 }]
    }
    ```

11. **`POST /api/fraud/rules/run`**
    - Response: `{ "alerts_created": 1 }`

---

### 4.8 Admin & Auditor (`src/api/admin.js`)

1. **`GET /api/admin/dashboard`** *(Admin)*
   ```json
   {
     "stats": {
       "active_users": 10,
       "today_volume": "0.00",
       "today_fees": "0.00",
       "open_alerts": 5
     },
     "daily_volume": [{ "date": "11-20", "volume": 1250.0 }],
     "ledger_balanced": true,
     "trial_balance": "0.00",
     "latest_audit": [ { "audit_id": 25, "created_at": "...", "actor_name": "...", "action": "...", "entity_type": "SYSTEM", "entity_id": 0 } ]
   }
   ```

2. **Users & KYC (`UsersListPage.jsx`, `UserDetailPage.jsx`)**
   - `GET /api/admin/users?role=&status=&search=&page=&pageSize=` -> Paginated `{ items, page, pageSize, total }`. Item fields: `user_id`, `name`, `email`, `phone`, `roles`, `kyc_status`, `status`, `created_at`.
   - `GET /api/admin/users/:id` -> User object + `date_of_birth`, `address`, `wallets: [{ wallet_id, label, wallet_no, wallet_type, balance, status }]`, `recent_transactions: [...]`.
   - `PATCH /api/admin/users/:id/status` -> Body: `{ "status": "SUSPENDED" }`.
   - `PATCH /api/admin/users/:id/roles` -> Body: `{ "roles": ["ADMIN", "FRAUD_ANALYST"] }`.
   - `POST /api/admin/staff` -> Body: `{ "name": "...", "phone": "017...", "email": "...", "roles": ["FRAUD_ANALYST"] }`.
   - `PATCH /api/admin/kyc/:holderId` -> Body: `{ "status": "VERIFIED" }`. *(Note: `UserDetailPage.jsx` currently passes `user_id` from URL `:id` as `holderId`.)*

3. **Agents & Float (`AgentsListPage.jsx`)**
   - `GET /api/admin/agents` -> **Array** of `{ user_id, name, phone, email, status, kyc_status, agent_profile: { agent_code, outlet_name, district, commission_rate }, wallet_no, wallet_status, balance }`.
   - `POST /api/admin/agents` -> Body: `{ "name": "...", "phone": "017...", "email": "", "agent_code": "AG-DHK-003", "outlet_name": "...", "district": "Dhaka", "commission_rate": "0.0040" }`.
   - `POST /api/admin/float-load` -> Body: `{ "agentWalletNo": "AG-DHK-001", "amount": "50000.00" }`.

4. **Wallets & Limits (`WalletsListPage.jsx`)**
   - `GET /api/admin/wallets?status=&search=&page=&pageSize=` -> Paginated `{ items, page, pageSize, total }`. Item fields: `wallet_id`, `wallet_no`, `label`, `wallet_type`, `status`, `holder_name`, `holder_phone`, `balance`.
   - `PATCH /api/admin/wallets/:id/status` -> Body: `{ "status": "FROZEN" }`.
   - `GET /api/admin/wallets/:walletId/limits` -> **Array** of `{ wallet_id, limit_type, max_amount, effective_from, effective_to }`.
   - `POST /api/admin/wallets/:walletId/limits` -> Body: `{ "limit_type": "PER_TXN", "max_amount": "25000.00", "effective_from": "2026-11-20" }`.
   - `POST /api/admin/wallets/:walletId/limits/end` -> Body: `{ "type": "PER_TXN", "from": "2026-01-01" }`.

5. **Fee Rules (`FeeRulesPage.jsx`)**
   - `GET /api/admin/fee-rules` -> **Array** of `{ fee_rule_id, type_code, min_amount, max_amount, fee_flat, fee_percent, effective_from, effective_to }`.
   - `POST /api/admin/fee-rules` -> Body: `{ type_code, min_amount, max_amount, fee_flat, fee_percent, effective_from, effective_to }`.
   - `PUT /api/admin/fee-rules/:id` -> Body: same fields as `POST`.
   - `DELETE /api/admin/fee-rules/:id` -> `{ "success": true }`.

6. **Risk Rules (`RiskRulesPage.jsx`)**
   - `GET /api/admin/risk-rules` -> **Array** of `{ rule_id, rule_code, description, severity, is_active, params }`.
   - `PATCH /api/admin/risk-rules/:id` -> Body: `{ "is_active": true, "severity": "HIGH" }`.
   - `GET /api/admin/risk-rules/:id/params` -> Key/value object (e.g., `{ "window_minutes": "10", "max_transfers": "5" }`).
   - `PUT /api/admin/risk-rules/:id/params` -> Body: `{ "params": { "window_minutes": "10", "max_transfers": "5" } }`.

7. **Transactions & Reversal (`AdminTransactionsPage.jsx`)** *(Admin & Auditor read; Admin only reverse)*
   - `GET /api/admin/transactions?type=&status=&from=&to=&search=&page=&pageSize=` -> Paginated `{ items, page, pageSize, total }` with `source_ref`, `dest_ref`, `note`.
   - `POST /api/admin/transactions/:id/reverse` -> Body: `{ "reason": "..." }`. Response includes `transaction_id`, `reference_no`.

8. **Ledger & Audit (`LedgerPage.jsx`, `AuditLogPage.jsx`)** *(Admin & Auditor)*
   - `GET /api/admin/ledger/accounts` -> **Array** of `{ ledger_account_id, account_kind, wallet_id, system_code, name, wallet_no, balance, allow_negative }`.
   - `GET /api/admin/ledger/trial-balance` -> `{ "accounts": [...], "trial_balance": "0.00", "is_balanced": true }`.
   - `GET /api/admin/ledger/journal?reference=TX-DEMO-003` ->
     ```json
     {
       "journal_id": 3,
       "transaction_id": 3,
       "reference_no": "TX-DEMO-003",
       "status": "POSTED",
       "posted_at": "2026-10-25T12:15:00Z",
       "description": "SEND_MONEY Rent share",
       "entries": [
         { "entry_id": 5, "account_name": "...", "account_ref": "01711111111", "side": "DEBIT", "amount": "1205.00", "debit": "1205.00", "credit": null }
       ],
       "total_debit": "1205.00",
       "total_credit": "1205.00",
       "is_balanced": true
     }
     ```
   - `GET /api/admin/audit?action=&entity_type=&search=&page=&pageSize=` -> Paginated `{ items, page, pageSize, total }`. Item fields: `audit_id`, `actor_user_id`, `actor_name`, `action`, `entity_type`, `entity_id`, `old_values`, `new_values`, `created_at`.

---

## 5. Role Access Expectations in the Frontend

Enforced via `frontend/src/routes.jsx`, `ProtectedRoute.jsx`, and `AdminTransactionsPage.jsx`:
- **Customer routes (`/dashboard`, `/wallets`, `/wallets/:id`, `/send`, `/transactions`, `/beneficiaries`, `/profile`):** `CUSTOMER`, `ADMIN`
- **Transaction receipt (`/transactions/:id`):** `CUSTOMER`, `ADMIN`, `AGENT` *(Note: `AlertDetailPage` links analysts here when clicking window transactions, though `routes.jsx` does not currently include `FRAUD_ANALYST` on `/transactions/:id`.)*
- **Agent routes (`/agent`, `/agent/cash-in`, `/agent/cash-out`, `/agent/history`):** `AGENT`, `ADMIN`
- **Fraud routes (`/fraud/alerts`, `/fraud/alerts/:id`, `/fraud/cases`, `/fraud/cases/:id`, `/fraud/analytics`):** `FRAUD_ANALYST`, `ADMIN`
- **Admin-only routes (`/admin`, `/admin/users`, `/admin/users/:id`, `/admin/agents`, `/admin/wallets`, `/admin/fees`, `/admin/risk-rules`):** `ADMIN`
- **Admin & Auditor shared routes (`/admin/transactions`, `/admin/ledger`, `/admin/audit`):** `ADMIN`, `AUDITOR` (`AUDITOR` has no Reverse button on `/admin/transactions`).

---

## 6. Contract Reconciliation: Frontend vs. Backend Build Plan

When transitioning from mock mode (`VITE_USE_MOCK=true`) to the Express backend (`VITE_USE_MOCK=false`), the following exact differences exist between `frontend/src/` and the Project Build Plan (Section 4) / existing `backend/src/modules/auth/`:

### 6.1 Endpoint Path & HTTP Method Mismatches

| Operation | Frontend Calls (`src/api/*`) | Build Plan Section 4.6 Specifies |
|---|---|---|
| Open additional wallet | `POST /api/wallets/open` | `POST /api/wallets` |
| Update beneficiary | `PUT /api/beneficiaries/:id` | `PATCH /api/beneficiaries/:id` |
| Fee quote | `POST /api/transactions/quote` (`{ type, amount }`) | `GET /api/transactions/quote?type=&amount=` |
| Agent customer lookup | `GET /api/agent/customer-lookup?phone=` | `GET /api/agent/customers/lookup?phone=` |
| Agent history | `GET /api/agent/history` | `GET /api/agent/transactions` |
| Run fraud rules | `POST /api/fraud/rules/run` | `POST /api/fraud/run` |
| Update user status | `PATCH /api/admin/users/:id/status` | `PATCH /api/admin/users/:id` |
| Update user roles | `PATCH /api/admin/users/:id/roles` | `PUT /api/admin/users/:id/roles` |
| Create staff user | `POST /api/admin/staff` | `POST /api/admin/users` |
| Update KYC | `PATCH /api/admin/kyc/:holderId` | `PATCH /api/admin/holders/:id/kyc` |
| List wallet limits | `GET /api/admin/wallets/:walletId/limits` | *(Not listed in 4.6, required by UI)* |
| End wallet limit | `POST /api/admin/wallets/:walletId/limits/end` | `PATCH /api/admin/wallets/:id/limits` |
| Update fee rule | `PUT /api/admin/fee-rules/:id` | `PATCH /api/admin/fee-rules/:id` |
| Risk rules & params | `GET/PATCH/PUT /api/admin/risk-rules...` | `GET/PATCH/PUT /api/risk-rules...` |
| Ledger accounts & TB | `GET /api/admin/ledger/accounts`, `.../trial-balance` | `GET /api/ledger/accounts`, `.../trial-balance` |
| Journal lookup | `GET /api/admin/ledger/journal?reference=` | `GET /api/ledger/journals/:id` |
| Audit logs | `GET /api/admin/audit` | `GET /api/audit-logs` |

### 6.2 Payload, Query Param & Field Mismatches

1. **Key Casing (`snake_case` vs `camelCase`):**
   - Existing `backend/src/modules/auth/` and Build Plan Section 4.4 use `camelCase` (`fullName`, `dateOfBirth`, `total`, `id`).
   - Frontend `src/features/**` reads `snake_case` (`name`, `user_id`, `date_of_birth`, `kyc_status`, `wallet_id`, `wallet_no`, `transaction_id`, `reference_no`, `fee_amount`, `total_debit`, etc.).
2. **Search Query Parameter:** Frontend sends `?search=...` (`transactions.list`, `admin.listUsers`, `admin.listWallets`, `admin.listAllTransactions`, `admin.auditLogs`), whereas Build Plan Section 4.4 mentions `?q=...`.
3. **Register Payload & Validation (`RegisterPage.jsx` vs `backend/src/modules/auth/auth.schemas.js`):**
   - Frontend sends `{ name, phone, date_of_birth, address, password }` and allows 6+ character passwords.
   - Backend Stage 2 `registerSchema` strictly requires `{ fullName, phone, dateOfBirth, address, password }` and enforces 8+ character passwords.
4. **Login & `/auth/me` Shapes (`Topbar.jsx`, `ProfilePage.jsx` vs `backend/src/modules/auth/auth.controller.js`):**
   - Backend `POST /auth/login` returns `{ id, fullName, roles }`.
   - Backend `GET /auth/me` returns `{ id, phone, status, roles, holder: { id, type, fullName, dateOfBirth, address, kycStatus } }`.
   - Frontend reads top-level `user.name`, `user.phone`, `user.email`, `user.date_of_birth`, `user.address`, `user.kyc_status`, `user.created_at`.
5. **Quote Field Name:** Frontend reads `quoteData.total_debit`; Build Plan 4.7 specifies `total`.
6. **Admin Float Load Idempotency:** `AgentsListPage.jsx` / `admin.loadFloat` currently sends `{ agentWalletNo, amount }` without `idempotencyKey`, whereas Build Plan 4.7 expects `idempotencyKey`.
7. **Admin KYC ID Parameter:** `UserDetailPage.jsx` calls `adminApi.updateKyc(id, newKyc)` where `id` is `user_id`, while the backend route expects `holder_id` (`holders/:id/kyc`).
8. **Error Codes:** Frontend `ERROR_MESSAGES` maps `UNAUTHORIZED`, `INVALID_CREDENTIALS`, and `PHONE_ALREADY_EXISTS`; backend `backend/src/lib/errors.js` throws `UNAUTHENTICATED` and `PHONE_ALREADY_REGISTERED`.
9. **Frontend-Stubbed / Unwired Plan Endpoints:**
   - `ProfilePage.jsx` simulates `PATCH /api/me` and `PATCH /api/me/password` locally with `setTimeout` instead of calling `http.js`.
   - `CashOutPage.jsx` calculates the 1.85% fee locally via `calculateFee` instead of calling `transactions.quote`.
   - `CaseDetailPage.jsx` has a hardcoded analyst `<Select>` (`value="2"`, `value="1"`) rather than fetching an analyst list.
   - Build Plan routes with no current UI callers: `PATCH /wallets/:id`, `GET /admin/holders`, `PATCH /admin/agents/:id`, `DELETE /admin/wallets/:id/limits/:type/:from`, `/admin/wallet-types`, `POST/DELETE /risk-rules`, `/reports/daily-volume`, `/reports/fee-revenue`, `/demo/race`.
