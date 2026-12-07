#!/usr/bin/env bash
# SentinelPay Stage 7D admin users, KYC, agents, transactions, and dashboard integration tests.
# Run from any directory with: bash backend/tests/integration/test-admin-users-agents.sh

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
cd "$BACKEND_DIR" || exit 1

BASE_URL="${API_BASE_URL:-http://127.0.0.1:8080}"

if ! command -v curl >/dev/null 2>&1; then
  echo "ERROR: curl is required." >&2
  exit 2
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "ERROR: jq is required." >&2
  exit 2
fi

if [[ ! -f .env ]]; then
  echo "ERROR: backend/.env was not found." >&2
  exit 2
fi

DEMO_PASSWORD="$(node --env-file=.env --input-type=module -e 'process.stdout.write(process.env.DEMO_USER_PASSWORD ?? "")' 2>/dev/null)"
if [[ -z "$DEMO_PASSWORD" ]]; then
  echo "ERROR: DEMO_USER_PASSWORD is missing from backend/.env." >&2
  exit 2
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
BODY_FILE="$TMP_DIR/response.json"

ADMIN_COOKIE="$TMP_DIR/admin.cookies"
CUST_COOKIE="$TMP_DIR/cust.cookies"
AUDITOR_COOKIE="$TMP_DIR/auditor.cookies"
AGENT_COOKIE="$TMP_DIR/agent.cookies"
EPHEMERAL_CUST_COOKIE="$TMP_DIR/eph_cust.cookies"

PASS_COUNT=0
FAIL_COUNT=0
HTTP_CODE="000"

pass() {
  printf '  PASS  %s\n' "$1"
  PASS_COUNT=$((PASS_COUNT + 1))
}

fail() {
  printf '  FAIL  %s\n' "$1"
  if [[ -s "$BODY_FILE" ]]; then
    jq . "$BODY_FILE" 2>/dev/null || cat "$BODY_FILE"
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
}

assert_status() {
  local expected="$1"
  local actual="$2"
  local label="$3"
  if [[ "$actual" == "$expected" ]]; then
    pass "$label (HTTP $actual)"
  else
    printf '  FAIL  %s (expected HTTP %s, received %s)\n' "$label" "$expected" "$actual"
    if [[ -s "$BODY_FILE" ]]; then
      jq . "$BODY_FILE" 2>/dev/null || cat "$BODY_FILE"
    fi
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

assert_json() {
  local filter="$1"
  local label="$2"
  shift 2
  if jq -e "$@" "$filter" "$BODY_FILE" >/dev/null 2>&1; then
    pass "$label"
  else
    fail "$label"
  fi
}

request() {
  local method="$1"
  local url="$2"
  local json_body="${3-}"
  if (( $# >= 3 )); then
    shift 3
  else
    shift "$#"
  fi

  local -a args=(--silent --show-error --output "$BODY_FILE" --write-out '%{http_code}' -X "$method")
  if [[ -n "$json_body" ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$json_body")
  fi

  HTTP_CODE="$(curl "${args[@]}" "$@" "$url" 2>/dev/null || true)"
  [[ -n "$HTTP_CODE" ]] || HTTP_CODE="000"
}

login_as() {
  local phone="$1"
  local password="$2"
  local cookie_file="$3"
  local label="$4"
  local payload
  payload="$(jq -nc --arg phone "$phone" --arg password "$password" '{phone:$phone,password:$password}')"
  request POST "$BASE_URL/api/auth/login" "$payload" -c "$cookie_file"
  if [[ "$HTTP_CODE" == "429" ]]; then
    echo "ERROR: Rate limited while logging in as $label (429). Wait for the 15-minute window or restart the test server." >&2
    exit 1
  fi
  assert_status "200" "$HTTP_CODE" "Login as $label"
}

printf '=== SentinelPay Stage 7D Integration Tests ===\n'
printf 'Target: %s\n\n' "$BASE_URL"

TS_TAIL="$(printf '%05d' "$(( $(date +%s) % 100000 ))")"
PID_TAIL="$(printf '%02d' "$(( $$ % 100 ))")"
UNIQ="${TS_TAIL}${PID_TAIL}"

STAFF_PHONE="0193${UNIQ}"
EPH_CUST_PHONE="0184${UNIQ}"
NEW_AGENT_PHONE="0165${UNIQ}"
ROLLBACK_AGENT_PHONE="0156${UNIQ}"
NEW_AGENT_CODE="AG7D${UNIQ}"
STAFF_PASS="StaffPass123!"
AGENT_PASS="AgentPass123!"

printf '1. Checking server reachability and role logins\n'
request GET "$BASE_URL/api/health" ""
assert_status "200" "$HTTP_CODE" "Health check reachable"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: Backend server is not reachable at $BASE_URL." >&2
  exit 1
fi

login_as "01700000000" "$DEMO_PASSWORD" "$ADMIN_COOKIE" "Demo Admin"
ADMIN_USER_ID="$(jq -r '.id' "$BODY_FILE")"

login_as "01711111111" "$DEMO_PASSWORD" "$CUST_COOKIE" "Demo Customer"

printf '\n2. Verifying unauthenticated and non-admin guards\n'
request GET "$BASE_URL/api/admin/users" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated GET /api/admin/users returns 401"

request GET "$BASE_URL/api/admin/transactions" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated GET /api/admin/transactions returns 401"

request GET "$BASE_URL/api/admin/dashboard" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated GET /api/admin/dashboard returns 401"

request GET "$BASE_URL/api/admin/users" "" -b "$CUST_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from GET /api/admin/users (403)"

request GET "$BASE_URL/api/admin/transactions" "" -b "$CUST_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from GET /api/admin/transactions (403)"

request GET "$BASE_URL/api/admin/dashboard" "" -b "$CUST_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from GET /api/admin/dashboard (403)"

printf '\n3. Testing staff user creation, detail lookup, status transitions, and role management\n'
BAD_STAFF_PAYLOAD="$(jq -nc --arg phone "$STAFF_PHONE" --arg password "$STAFF_PASS" \
  '{phone:$phone,password:$password,roles:["CUSTOMER"]}')"
request POST "$BASE_URL/api/admin/users" "$BAD_STAFF_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "400" "$HTTP_CODE" "POST /api/admin/users rejects non-staff role CUSTOMER"

STAFF_PAYLOAD="$(jq -nc --arg phone "$STAFF_PHONE" --arg email "auditor.${UNIQ}@sentinelpay.local" --arg password "$STAFF_PASS" \
  '{phone:$phone,email:$email,password:$password,roles:["AUDITOR"]}')"
request POST "$BASE_URL/api/admin/users" "$STAFF_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "POST /api/admin/users creates staff AUDITOR user"
assert_json '.phone == $p and (.roles | index("AUDITOR") != null) and .status == "ACTIVE"' \
  "Created staff user has AUDITOR role and ACTIVE status" --arg p "$STAFF_PHONE"
STAFF_USER_ID="$(jq -r '.userId' "$BODY_FILE")"

request POST "$BASE_URL/api/admin/users" "$STAFF_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "409" "$HTTP_CODE" "POST /api/admin/users rejects duplicate phone with 409"

login_as "$STAFF_PHONE" "$STAFF_PASS" "$AUDITOR_COOKIE" "New Staff Auditor"

request GET "$BASE_URL/api/admin/transactions?page=1&pageSize=10" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Auditor can access GET /api/admin/transactions (200)"
assert_json '(.items | type == "array") and (.total | type == "number")' \
  "Auditor receives paginated transactions payload"

request GET "$BASE_URL/api/admin/users" "" -b "$AUDITOR_COOKIE"
assert_status "403" "$HTTP_CODE" "Auditor blocked from GET /api/admin/users (403)"

request GET "$BASE_URL/api/admin/dashboard" "" -b "$AUDITOR_COOKIE"
assert_status "403" "$HTTP_CODE" "Auditor blocked from GET /api/admin/dashboard (403)"

request GET "$BASE_URL/api/admin/users?search=${STAFF_PHONE}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/users filters by search"
assert_json '(.items | length == 1) and (.items[0].userId == $id)' \
  "Filtered user list returns the created staff user" --argjson id "$STAFF_USER_ID"

request GET "$BASE_URL/api/admin/users/$STAFF_USER_ID" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/users/:id returns user detail"
assert_json '.userId == $id and .holder == null and (.wallets | length == 0)' \
  "Staff user detail has null holder and empty wallets" --argjson id "$STAFF_USER_ID"

request PATCH "$BASE_URL/api/admin/users/$ADMIN_USER_ID" '{"status":"SUSPENDED"}' -b "$ADMIN_COOKIE"
assert_status "409" "$HTTP_CODE" "Admin cannot suspend own account (409)"

request PUT "$BASE_URL/api/admin/users/$ADMIN_USER_ID/roles" '{"roles":["AUDITOR"]}' -b "$ADMIN_COOKIE"
assert_status "409" "$HTTP_CODE" "Admin cannot remove ADMIN role from own account (409)"

request PATCH "$BASE_URL/api/admin/users/$STAFF_USER_ID" '{"status":"SUSPENDED"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin suspends staff user"
assert_json '.status == "SUSPENDED"' "Staff user status updated to SUSPENDED"

request GET "$BASE_URL/api/auth/me" "" -b "$AUDITOR_COOKIE"
assert_status "401" "$HTTP_CODE" "Suspended staff user receives 401 on /api/auth/me"

request PATCH "$BASE_URL/api/admin/users/$STAFF_USER_ID" '{"status":"ACTIVE"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin restores staff user status to ACTIVE"
assert_json '.status == "ACTIVE"' "Staff user status restored to ACTIVE"

request GET "$BASE_URL/api/auth/me" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Restored staff user regains access to /api/auth/me"

request PUT "$BASE_URL/api/admin/users/$STAFF_USER_ID/roles" '{"roles":["AUDITOR","FRAUD_ANALYST"]}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "PUT /api/admin/users/:id/roles updates staff roles"
assert_json '(.roles | length == 2) and (.roles | index("FRAUD_ANALYST") != null)' \
  "Staff user now holds AUDITOR and FRAUD_ANALYST roles"

printf '\n4. Testing holders listing and KYC status transitions\n'
EPH_REG_PAYLOAD="$(jq -nc --arg phone "$EPH_CUST_PHONE" --arg password "$DEMO_PASSWORD" \
  '{fullName:"Stage Seven Holder",phone:$phone,dateOfBirth:"1995-03-12",address:"45 Green Road, Dhaka",password:$password}')"
request POST "$BASE_URL/api/auth/register" "$EPH_REG_PAYLOAD" -c "$EPHEMERAL_CUST_COOKIE"
assert_status "201" "$HTTP_CODE" "Registered ephemeral customer holder for KYC test"

request GET "$BASE_URL/api/admin/holders?kycStatus=UNVERIFIED&holderType=CUSTOMER&search=${EPH_CUST_PHONE}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/holders filters unverified customer"
assert_json '(.items | length == 1) and (.items[0].kycStatus == "UNVERIFIED")' \
  "Filtered holders response includes new UNVERIFIED customer"
EPH_HOLDER_ID="$(jq -r '.items[0].holderId' "$BODY_FILE")"

request PATCH "$BASE_URL/api/admin/holders/$EPH_HOLDER_ID/kyc" '{"kycStatus":"VERIFIED"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "PATCH /api/admin/holders/:id/kyc verifies holder"
assert_json '.kycStatus == "VERIFIED"' "Holder KYC updated to VERIFIED"

request PATCH "$BASE_URL/api/admin/holders/$EPH_HOLDER_ID/kyc" '{"kycStatus":"REJECTED"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "PATCH /api/admin/holders/:id/kyc updates holder to REJECTED"
assert_json '.kycStatus == "REJECTED"' "Holder KYC updated to REJECTED"

printf '\n5. Testing atomic agent creation, rollback on duplicate agentCode, and agent update\n'
AGENT_PAYLOAD="$(jq -nc \
  --arg fullName "Stage7D Agent" \
  --arg phone "$NEW_AGENT_PHONE" \
  --arg email "agent.${UNIQ}@sentinelpay.local" \
  --arg password "$AGENT_PASS" \
  --arg agentCode "$NEW_AGENT_CODE" \
  '{fullName:$fullName,phone:$phone,email:$email,dateOfBirth:"1990-07-20",address:"88 Motijheel, Dhaka",password:$password,agentCode:$agentCode,outletName:"Motijheel Test Outlet",district:"Dhaka",commissionRate:"0.0085"}')"

request POST "$BASE_URL/api/admin/agents" "$AGENT_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "POST /api/admin/agents creates agent atomically"
assert_json '.agentProfile.agentCode == $code and .walletNo == $code and .balance == "0.00" and .kycStatus == "VERIFIED"' \
  "Created agent has matching agentCode/walletNo, zero balance, and VERIFIED KYC" --arg code "$NEW_AGENT_CODE"
NEW_AGENT_HOLDER_ID="$(jq -r '.holderId' "$BODY_FILE")"
NEW_AGENT_USER_ID="$(jq -r '.userId' "$BODY_FILE")"

DUP_CODE_AGENT_PAYLOAD="$(jq -nc \
  --arg phone "$ROLLBACK_AGENT_PHONE" \
  --arg password "$AGENT_PASS" \
  --arg agentCode "$NEW_AGENT_CODE" \
  '{fullName:"Rollback Agent",phone:$phone,dateOfBirth:"1991-01-15",address:"10 Mirpur, Dhaka",password:$password,agentCode:$agentCode,outletName:"Dup Outlet",district:"Dhaka",commissionRate:"0.0050"}')"
request POST "$BASE_URL/api/admin/agents" "$DUP_CODE_AGENT_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "409" "$HTTP_CODE" "POST /api/admin/agents rejects duplicate agentCode with 409"

request GET "$BASE_URL/api/admin/users?search=${ROLLBACK_AGENT_PHONE}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/users verifies rollback of failed agent creation"
assert_json '(.items | length == 0)' "No orphaned app_users row left after duplicate agentCode failure"

login_as "$NEW_AGENT_PHONE" "$AGENT_PASS" "$AGENT_COOKIE" "New Agent"

request GET "$BASE_URL/api/agent/dashboard" "" -b "$AGENT_COOKIE"
assert_status "200" "$HTTP_CODE" "New agent can open GET /api/agent/dashboard"
assert_json '.floatWallet.walletNo == $code and .floatBalance == "0.00"' \
  "New agent dashboard shows AGENT_FLOAT wallet with 0.00 balance" --arg code "$NEW_AGENT_CODE"

request GET "$BASE_URL/api/admin/agents" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/agents lists agents"
assert_json 'any(.[]; .holderId == $hid and .agentProfile.agentCode == $code)' \
  "Agent directory includes newly created agent" --argjson hid "$NEW_AGENT_HOLDER_ID" --arg code "$NEW_AGENT_CODE"

request PATCH "$BASE_URL/api/admin/agents/$NEW_AGENT_HOLDER_ID" \
  '{"outletName":"Updated Motijheel Outlet","district":"Gazipur","commissionRate":"0.0110"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "PATCH /api/admin/agents/:id updates agent profile"
assert_json '.agentProfile.outletName == "Updated Motijheel Outlet" and .agentProfile.district == "Gazipur" and .agentProfile.commissionRate == "0.0110"' \
  "Agent profile fields updated"

request GET "$BASE_URL/api/admin/users/$NEW_AGENT_USER_ID" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/users/:id shows agent holder, profile, and float wallet"
assert_json '.holder.holderId == $hid and .agentProfile.agentCode == $code and (.wallets | length == 1)' \
  "User detail reflects linked agent holder, profile, and float wallet" --argjson hid "$NEW_AGENT_HOLDER_ID" --arg code "$NEW_AGENT_CODE"

printf '\n6. Testing admin transactions listing and admin dashboard\n'
request GET "$BASE_URL/api/admin/transactions?type=SEND_MONEY&status=COMPLETED&page=1&pageSize=10" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/transactions filters by type and status"
assert_json '(.items | type == "array") and (.page == 1) and (.pageSize == 10)' \
  "Admin transactions returns valid pagination shape"

request GET "$BASE_URL/api/admin/transactions?from=2026-12-10&to=2026-12-01" "" -b "$ADMIN_COOKIE"
assert_status "400" "$HTTP_CODE" "GET /api/admin/transactions rejects from > to (400)"

request GET "$BASE_URL/api/admin/dashboard" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/admin/dashboard returns overview metrics"
assert_json '(.stats.activeUsers >= 1) and (.dailyVolume | length == 14) and .ledgerBalanced == true and .trialBalance == "0.00" and (.latestAudit | type == "array")' \
  "Admin dashboard includes activeUsers, 14-day dailyVolume, balanced trialBalance, and latestAudit"

printf '\n7. Verifying audit log records for Slice 7D mutations\n'
request GET "$BASE_URL/api/audit-logs?page=1&pageSize=25" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/audit-logs returns recent audit events"
for action in CREATE_STAFF_USER UPDATE_USER_STATUS UPDATE_USER_ROLES UPDATE_HOLDER_KYC CREATE_AGENT UPDATE_AGENT_PROFILE; do
  assert_json 'any(.items[]; .action == $act)' "Audit log contains $action" --arg act "$action"
done

printf '\n'
printf '%s\n' '----------------------------------------'
printf 'Passed: %d\n' "$PASS_COUNT"
printf 'Failed: %d\n' "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
