#!/usr/bin/env bash
# SentinelPay Stage 7C admin wallets & limits integration tests.
# Run from any directory with: bash backend/tests/integration/test-admin-wallets-limits.sh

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

login_user() {
  local phone="$1"
  local password="$2"
  local cookie_file="$3"
  local label="$4"
  local payload
  payload="$(jq -n --arg phone "$phone" --arg password "$password" '{phone:$phone,password:$password}')"
  request POST "$BASE_URL/api/auth/login" "$payload" -c "$cookie_file"
  if [[ "$HTTP_CODE" == "429" ]]; then
    echo "ERROR: Login rate limiter triggered (429). Restart the API server to reset the in-memory limiter and re-run." >&2
    exit 2
  fi
  assert_status 200 "$HTTP_CODE" "Log in as $label ($phone)"
}

printf '\nSentinelPay Stage 7C admin wallets & limits tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision ephemeral customer wallet and verify admin role guard\n'
SUFFIX="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
CUST_PHONE="018${SUFFIX}"
CUST_PW='Stage7WalletsPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$CUST_PHONE" --arg pw "$CUST_PW" '{fullName:"Stage 7C Owner", phone:$p, dateOfBirth:"1998-03-15", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register ephemeral customer ($CUST_PHONE)"

login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Admin'
login_user "$CUST_PHONE" "$CUST_PW" "$CUST_COOKIE" 'Customer'

request GET "$BASE_URL/api/wallets" '' -b "$CUST_COOKIE"
WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

request GET "$BASE_URL/api/admin/wallets" '' -b "$CUST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access admin wallets list'

printf '\n[2] Search wallets and freeze/unfreeze/close lifecycle\n'
request GET "$BASE_URL/api/admin/wallets?search=$CUST_PHONE&walletType=PERSONAL" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin searches wallets by phone and type'
assert_json '.total == 1 and .items[0].walletId == $wid and .items[0].status == "ACTIVE"' \
  'Search locates the ephemeral customer wallet' --argjson wid "$WALLET_ID"

request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/status" '{"status":"FROZEN"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin freezes wallet'
assert_json '.status == "FROZEN"' 'Wallet status updated to FROZEN'

request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/status" '{"status":"ACTIVE"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin unfreezes wallet'
assert_json '.status == "ACTIVE"' 'Wallet status restored to ACTIVE'

request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/status" '{"status":"CLOSED"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin closes wallet'
assert_json '.status == "CLOSED" and (.closedAt != null)' 'Closed wallet has closedAt timestamp'

request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/status" '{"status":"ACTIVE"}' -b "$ADMIN_COOKIE"
assert_status 409 "$HTTP_CODE" 'Reopening a CLOSED wallet is rejected'
assert_json '.error.code == "CONFLICT"' 'Closed wallet transition returns CONFLICT'

printf '\n[3] Wallet limits CRUD, overlap rejection, ending, and future-only deletion\n'
request GET "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin lists wallet override limits'
assert_json 'length == 0' 'Fresh wallet starts with 0 per-wallet overrides (inherits global KYC tier)'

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
TOMORROW_DHAKA="$(node -e "
  const d = new Date(process.argv[1] + 'T00:00:00.000Z');
  d.setUTCDate(d.getUTCDate() + 1);
  process.stdout.write(d.toISOString().slice(0, 10));
" "$TODAY_DHAKA")"
FUTURE_START="2028-01-01"

# Create initial active DAILY override starting today
request POST "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" \
  "$(jq -n --arg from "$TODAY_DHAKA" '{limitType:"DAILY",maxAmount:"60000.00",effectiveFrom:$from,effectiveTo:null}')" \
  -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin adds initial active DAILY override'
assert_json '.effectiveFrom == $from and .maxAmount == "60000.00"' 'Active DAILY override created' --arg from "$TODAY_DHAKA"

# Overlapping DAILY limit while existing open-ended limit starts today -> 409
request POST "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" \
  "$(jq -n --arg from "$FUTURE_START" '{limitType:"DAILY",maxAmount:"75000.00",effectiveFrom:$from,effectiveTo:null}')" \
  -b "$ADMIN_COOKIE"
assert_status 409 "$HTTP_CODE" 'Adding overlapping DAILY limit returns 409'
assert_json '.error.code == "CONFLICT"' 'Overlap returns CONFLICT'

# Ending active DAILY limit on TODAY_DHAKA (== effectiveFrom) fails validation (must be > effectiveFrom)
request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" \
  "$(jq -n --arg from "$TODAY_DHAKA" '{limitType:"DAILY",effectiveFrom:$from,effectiveTo:$from}')" \
  -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Ending limit on effectiveFrom fails chk_limits_dates validation'

# Ending active DAILY limit on TOMORROW_DHAKA succeeds
request PATCH "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" \
  "$(jq -n --arg from "$TODAY_DHAKA" --arg to "$TOMORROW_DHAKA" '{limitType:"DAILY",effectiveFrom:$from,effectiveTo:$to}')" \
  -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin ends active DAILY limit on tomorrow'
assert_json '.effectiveTo == $to' 'Ended limit reflects effectiveTo' --arg to "$TOMORROW_DHAKA"

# Now adding a future DAILY limit starting 2028-01-01 succeeds
request POST "$BASE_URL/api/admin/wallets/$WALLET_ID/limits" \
  "$(jq -n --arg from "$FUTURE_START" '{limitType:"DAILY",maxAmount:"75000.00",effectiveFrom:$from,effectiveTo:null}')" \
  -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin adds non-overlapping future DAILY limit'
assert_json '.effectiveFrom == $from and .maxAmount == "75000.00"' 'Future limit created' --arg from "$FUTURE_START"

# Deleting already-started default DAILY limit fails with 409
request DELETE "$BASE_URL/api/admin/wallets/$WALLET_ID/limits/DAILY/$TODAY_DHAKA" '' -b "$ADMIN_COOKIE"
assert_status 409 "$HTTP_CODE" 'Deleting an already-started limit is rejected'
assert_json '.error.code == "CONFLICT"' 'Active limit deletion returns CONFLICT'

# Deleting future DAILY limit succeeds
request DELETE "$BASE_URL/api/admin/wallets/$WALLET_ID/limits/DAILY/$FUTURE_START" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin deletes future limit that has not started'
assert_json '.deleted == true' 'Delete response confirms deletion'

printf '\n[4] Audit log verification\n'
request GET "$BASE_URL/api/audit-logs?entityId=$WALLET_ID&pageSize=20" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin checks audit logs for wallet and limits'
assert_json '(.items | any(.action == "UPDATE_WALLET_STATUS")) and (.items | any(.action == "ADD_WALLET_LIMIT")) and (.items | any(.action == "END_WALLET_LIMIT")) and (.items | any(.action == "DELETE_WALLET_LIMIT"))' \
  'All four Slice 7C wallet & limit actions are recorded in audit_logs'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 7C admin wallets & limits results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
