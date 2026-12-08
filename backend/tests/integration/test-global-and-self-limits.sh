#!/usr/bin/env bash
# SentinelPay Phase 2 tiered global KYC limits & customer self-limits integration tests.
# Run from any directory with: bash backend/tests/integration/test-global-and-self-limits.sh

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
cd "$BACKEND_DIR" || exit 1

BASE_URL="${API_BASE_URL:-http://127.0.0.1:8080}"

for cmd in curl jq node; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: $cmd is required." >&2
    exit 2
  fi
done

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
AGENT_COOKIE="$TMP_DIR/agent.cookies"
CUST_A_COOKIE="$TMP_DIR/cust_a.cookies"
CUST_B_COOKIE="$TMP_DIR/cust_b.cookies"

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
    fail "$label (expected HTTP $expected, got HTTP $actual)"
  fi
}

assert_json() {
  local expr="$1"
  local label="$2"
  shift 2 || true
  if jq -e "$@" "$expr" "$BODY_FILE" >/dev/null 2>&1; then
    pass "$label"
  else
    fail "$label"
  fi
}

new_uuid() {
  node -e 'process.stdout.write(crypto.randomUUID())'
}

request() {
  local method="$1"
  local url="$2"
  local data="${3-}"
  if (( $# >= 3 )); then
    shift 3
  else
    shift "$#"
  fi

  local -a args=(
    -sS
    -o "$BODY_FILE"
    -w '%{http_code}'
    -X "$method"
    -H 'Accept: application/json'
    "$@"
  )

  if [[ -n "$data" ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$data")
  fi

  HTTP_CODE="$(curl "${args[@]}" "$url")" || HTTP_CODE="000"
  [[ -n "$HTTP_CODE" ]] || HTTP_CODE="000"
}

login_user() {
  local phone="$1"
  local password="$2"
  local cookie_file="$3"
  local label="$4"
  local payload
  payload="$(jq -n --arg phone "$phone" --arg password "$password" '{phone:$phone,password:$password}')"
  request POST "$BASE_URL/api/auth/login" "$payload" -c "$cookie_file"
  if [[ "$HTTP_CODE" == "429" ]]; then
    echo "ERROR: Login rate limiter triggered (429)." >&2
    exit 2
  fi
  assert_status 200 "$HTTP_CODE" "Log in as $label ($phone)"
}

printf '\nSentinelPay Phase 2 global KYC tier & customer self-limits tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE)." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision ephemeral customers & verify initial tier schedule\n'
SUFFIX="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
PHONE_A="016${SUFFIX}"
PHONE_B="015${SUFFIX}"
CUST_PW='Phase2LimitsPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_A" --arg pw "$CUST_PW" '{fullName:"Phase2 Alice", phone:$p, dateOfBirth:"1998-04-01", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_B" --arg pw "$CUST_PW" '{fullName:"Phase2 Bob", phone:$p, dateOfBirth:"1997-05-01", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register customer B ($PHONE_B)"

login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Admin'
login_user '01733333333' "$DEMO_PASSWORD" "$AGENT_COOKIE" 'Agent'
login_user "$PHONE_A" "$CUST_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$CUST_PW" "$CUST_B_COOKIE" 'Customer B'

request GET "$BASE_URL/api/auth/me" '' -b "$CUST_A_COOKIE"
HOLDER_A_ID="$(jq -r '.holder.id' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets" '' -b "$CUST_A_COOKIE"
WALLET_A_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

# Ensure Agent has plenty of float and cash-in 2000.00 to Customer A
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"5000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin loads float for test cash-in'

request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg to "$PHONE_A" --arg ik "$(new_uuid)" '{phone:$to,amount:"2000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 201 "$HTTP_CODE" 'Agent cashes in 2000.00 to Customer A'

request GET "$BASE_URL/api/wallets/global-limits" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer reads global KYC tier schedule'
assert_json '.UNVERIFIED.perTxn == "5000.00" and .UNVERIFIED.daily == "10000.00" and .UNVERIFIED.monthly == "30000.00" and .VERIFIED.perTxn == "25000.00" and .REJECTED.perTxn == .UNVERIFIED.perTxn and .REJECTED.daily == .UNVERIFIED.daily and .REJECTED.monthly == .UNVERIFIED.monthly' \
  'UNVERIFIED and REJECTED defaults match (5000/10000/30000) and VERIFIED is 25000/50000/200000'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Unverified customer wallet resolves UNVERIFIED global ceilings'
assert_json '.limits.perTxn.max == "5000.00" and .limits.perTxn.globalMax == "5000.00" and .limits.perTxn.selfMax == null' \
  'Wallet inherits UNVERIFIED global max with null selfMax'

printf '\n[2] Admin global KYC tier updates, guards, audit logs, and KYC transitions\n'
request GET "$BASE_URL/api/admin/global-limits" '' -b "$CUST_A_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access admin global limits endpoint'

request PUT "$BASE_URL/api/admin/global-limits/UNVERIFIED" '{"perTxn":"4000.00","daily":"8000.00","monthly":"20000.00"}' -b "$CUST_A_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot update global limits'

request PUT "$BASE_URL/api/admin/global-limits/UNVERIFIED" '{"perTxn":"9000.00","daily":"8000.00","monthly":"20000.00"}' -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Admin update rejecting perTxn > daily'

request PUT "$BASE_URL/api/admin/global-limits/UNVERIFIED" '{"perTxn":"4000.00","daily":"8000.00","monthly":"20000.00"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin updates UNVERIFIED global tier limits'
assert_json '.kycStatus == "UNVERIFIED" and .perTxn == "4000.00" and .daily == "8000.00" and .monthly == "20000.00"' \
  'Updated UNVERIFIED schedule returned'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.limits.perTxn.max == "4000.00" and .limits.daily.max == "8000.00"' \
  'Customer wallet immediately reflects updated UNVERIFIED global ceilings'

# Restore UNVERIFIED global limits back to default
request PUT "$BASE_URL/api/admin/global-limits/UNVERIFIED" '{"perTxn":"5000.00","daily":"10000.00","monthly":"30000.00"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin restores UNVERIFIED global defaults'

request GET "$BASE_URL/api/audit-logs?action=UPDATE_GLOBAL_WALLET_LIMITS&pageSize=10" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Audit log records UPDATE_GLOBAL_WALLET_LIMITS'
assert_json '.total >= 2 and (.items | any(.entityType == "GLOBAL_WALLET_LIMITS" and .newValues.kycStatus == "UNVERIFIED"))' \
  'Audit entry targets GLOBAL_WALLET_LIMITS'

# Switch KYC to REJECTED -> same limits as UNVERIFIED (5000/10000/30000)
request PATCH "$BASE_URL/api/admin/holders/$HOLDER_A_ID/kyc" '{"kycStatus":"REJECTED"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin sets holder KYC to REJECTED'
request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.limits.perTxn.max == "5000.00" and .limits.daily.max == "10000.00" and .limits.monthly.max == "30000.00"' \
  'REJECTED customer shares UNVERIFIED default ceilings'

# Switch KYC to VERIFIED -> upgrades to 25000/50000/200000
request PATCH "$BASE_URL/api/admin/holders/$HOLDER_A_ID/kyc" '{"kycStatus":"VERIFIED"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin verifies holder KYC'
request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.limits.perTxn.max == "25000.00" and .limits.daily.max == "50000.00" and .limits.monthly.max == "200000.00"' \
  'VERIFIED customer upgrades to VERIFIED ceilings'

printf '\n[3] Customer personal self-limits validation and runtime enforcement\n'
request PUT "$BASE_URL/api/wallets/$WALLET_A_ID/self-limits" '{"perTxn":"30000.00"}' -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Self-limit above global ceiling is rejected (400)'

request PUT "$BASE_URL/api/wallets/$WALLET_A_ID/self-limits" '{"perTxn":"5000.00","daily":"3000.00"}' -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Self-limit with effective perTxn > daily is rejected (400)'

request PUT "$BASE_URL/api/wallets/$WALLET_A_ID/self-limits" '{"perTxn":"200.00","daily":"400.00","monthly":"1500.00"}' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer sets valid personal self-limits (200 / 400 / 1500)'
assert_json '.limits.perTxn.max == "200.00" and .limits.perTxn.selfMax == "200.00" and .limits.perTxn.ceilingMax == "25000.00" and .limits.daily.max == "400.00" and .limits.monthly.max == "1500.00"' \
  'Wallet detail exposes selfMax, ceilingMax, and reduced effective max'

# Transfer exceeding personal PER_TXN (200) -> rejected by sp_post_transfer
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"250.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Transfer above personal PER_TXN cap is blocked'
assert_json '.error.code == "PER_TRANSACTION_LIMIT_EXCEEDED"' 'Returns PER_TRANSACTION_LIMIT_EXCEEDED'

# Two transfers of 150.00 succeed (daily used = 300.00 <= 400.00)
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"150.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'First 150.00 transfer within self-limit succeeds'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"150.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Second 150.00 transfer (300/400 daily) succeeds'

# Third 150.00 transfer pushes daily to 450.00 > 400.00 -> DAILY_LIMIT_EXCEEDED
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"150.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Third 150.00 transfer exceeding personal DAILY cap fails'
assert_json '.error.code == "DAILY_LIMIT_EXCEEDED"' 'Returns DAILY_LIMIT_EXCEEDED'

printf '\n[4] Admin tighter override wins (LEAST) and DELETE clears self-limit\n'
TODAY_DHAKA="$(node -e '
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  process.stdout.write(`${v.year}-${v.month}-${v.day}`);
')"
request POST "$BASE_URL/api/admin/wallets/$WALLET_A_ID/limits" \
  "$(jq -n --arg from "$TODAY_DHAKA" '{limitType:"PER_TXN",maxAmount:"100.00",effectiveFrom:$from,effectiveTo:null}')" \
  -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin sets tighter 100.00 per-wallet PER_TXN override'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.limits.perTxn.max == "100.00" and .limits.perTxn.adminMax == "100.00" and .limits.perTxn.selfMax == "200.00" and .limits.perTxn.ceilingMax == "100.00"' \
  'Effective limit uses LEAST(admin/global ceiling, self_limit)'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"120.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Transfer above tighter admin ceiling (100.00) is blocked'
assert_json '.error.code == "PER_TRANSACTION_LIMIT_EXCEEDED"' 'Returns PER_TRANSACTION_LIMIT_EXCEEDED'

request DELETE "$BASE_URL/api/wallets/$WALLET_A_ID/self-limits/PER_TXN" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer clears PER_TXN personal limit via DELETE'
assert_json '.limits.perTxn.selfMax == null and .limits.perTxn.max == "100.00"' \
  'PER_TXN selfMax is null and ceiling remains active'

printf '\n%s\n' '----------------------------------------'
printf 'Phase 2 global & self-limits test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
