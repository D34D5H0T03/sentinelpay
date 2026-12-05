#!/usr/bin/env bash
# SentinelPay Stage 3 wallet endpoint integration tests.
# Run from any directory with: bash backend/tests/integration/test-wallets.sh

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

CUST1_COOKIE="$TMP_DIR/cust1.cookies"
CUST2_COOKIE="$TMP_DIR/cust2.cookies"
ADMIN_COOKIE="$TMP_DIR/admin.cookies"
ANALYST_COOKIE="$TMP_DIR/analyst.cookies"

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

login_demo() {
  local phone="$1"
  local cookie_file="$2"
  local label="$3"
  local payload
  payload="$(jq -n --arg phone "$phone" --arg password "$DEMO_PASSWORD" '{phone:$phone,password:$password}')"
  request POST "$BASE_URL/api/auth/login" "$payload" -c "$cookie_file"
  if [[ "$HTTP_CODE" == "429" ]]; then
    echo "ERROR: Login rate limiter triggered (429). Restart the API server to reset the in-memory limiter and re-run." >&2
    exit 2
  fi
  assert_status 200 "$HTTP_CODE" "Log in as $label ($phone)"
}

printf '\nSentinelPay Stage 3 wallet tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Authentication checks\n'
request GET "$BASE_URL/api/wallets"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/wallets is rejected'

request GET "$BASE_URL/api/wallets/lookup?walletNo=01722222222"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/wallets/lookup is rejected'

printf '\n[2] Demo logins\n'
login_demo '01711111111' "$CUST1_COOKIE" 'Customer 1'
login_demo '01722222222' "$CUST2_COOKIE" 'Customer 2'
login_demo '01700000000' "$ADMIN_COOKIE" 'Admin'
login_demo '01700000001' "$ANALYST_COOKIE" 'Fraud Analyst'

printf '\n[3] List own wallets (GET /api/wallets)\n'
request GET "$BASE_URL/api/wallets" '' -b "$CUST1_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer 1 lists own wallets'
assert_json 'type == "array" and length >= 1 and (.[0].balance | type == "string")' 'Wallet list returns array with string balance'

W1_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
W1_NO="$(jq -r '.[0].walletNo' "$BODY_FILE")"
W1_BALANCE="$(jq -r '.[0].balance' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets" '' -b "$CUST2_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer 2 lists own wallets'
W2_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets" '' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot call GET /api/wallets'
assert_json '.error.code == "FORBIDDEN"' 'Non-customer receives FORBIDDEN'

printf '\n[4] Wallet detail, limits, and ownership isolation (GET /api/wallets/:id)\n'
request GET "$BASE_URL/api/wallets/$W1_ID" '' -b "$CUST1_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer 1 views own wallet detail'
assert_json '.balance == $bal and (.limits.perTxn.max | type == "string") and (.limits.daily.used | type == "string") and (.limits.daily.remaining | type == "string") and (.limits.monthly.remaining | type == "string")' \
  'Wallet detail includes derived balance and limit usage/remaining strings' \
  --arg bal "$W1_BALANCE"

request GET "$BASE_URL/api/wallets/$W2_ID" '' -b "$CUST1_COOKIE"
assert_status 404 "$HTTP_CODE" 'Customer 1 requesting Customer 2 wallet returns 404 (not 403)'
assert_json '.error.code == "NOT_FOUND"' 'Cross-owner read returns NOT_FOUND'

request GET "$BASE_URL/api/wallets/$W2_ID" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin can inspect any wallet detail'

request GET "$BASE_URL/api/wallets/$W1_ID" '' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst is forbidden from wallet detail endpoint'

request GET "$BASE_URL/api/wallets/not-a-number" '' -b "$CUST1_COOKIE"
assert_status 400 "$HTTP_CODE" 'Non-numeric wallet ID is rejected by Zod'
assert_json '.error.code == "VALIDATION_ERROR"' 'Invalid wallet ID returns VALIDATION_ERROR'

printf '\n[5] Wallet statement & running balance invariant (GET /api/wallets/:id/statement)\n'
request GET "$BASE_URL/api/wallets/$W1_ID/statement?page=1&pageSize=1" '' -b "$CUST1_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer 1 fetches paginated statement'
assert_json '.page == 1 and .pageSize == 1 and (.total >= 1) and (.items | length == 1)' 'Statement returns standard pagination envelope'
assert_json '.items[0].runningBalance == $bal' 'Newest statement runningBalance equals wallet balance' --arg bal "$W1_BALANCE"
assert_json '(.items[0].description | type == "string") and (.items[0].counterparty | type == "string")' 'Statement row includes MFS description and counterparty'

POSTED_AT="$(jq -r '.items[0].postedAt' "$BODY_FILE")"
DHAKA_DATE="$(node -e "
  const d = new Date(process.argv[1]);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const m = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  process.stdout.write(m.year + '-' + m.month + '-' + m.day);
" "$POSTED_AT")"

request GET "$BASE_URL/api/wallets/$W1_ID/statement?from=$DHAKA_DATE&to=$DHAKA_DATE" '' -b "$CUST1_COOKIE"
assert_status 200 "$HTTP_CODE" 'Statement date filter accepts valid Dhaka YYYY-MM-DD bounds'
assert_json '.total >= 1' 'Statement date filter matches entry posted on that Dhaka date'

request GET "$BASE_URL/api/wallets/$W2_ID/statement" '' -b "$CUST1_COOKIE"
assert_status 404 "$HTTP_CODE" 'Customer 1 requesting Customer 2 statement returns 404'

request GET "$BASE_URL/api/wallets/$W1_ID/statement?from=2026-12-10&to=2026-12-01" '' -b "$CUST1_COOKIE"
assert_status 400 "$HTTP_CODE" 'Inverted date range (from > to) is rejected'
assert_json '.error.code == "VALIDATION_ERROR"' 'Inverted date range returns VALIDATION_ERROR'

printf '\n[6] Recipient lookup (GET /api/wallets/lookup)\n'
request GET "$BASE_URL/api/wallets/lookup?walletNo=01722222222" '' -b "$CUST1_COOKIE"
assert_status 200 "$HTTP_CODE" 'Authenticated user can look up a recipient wallet'
assert_json '.walletNo == "01722222222" and .status == "ACTIVE" and (.maskedName | contains("***")) and (has("balance") | not) and (has("fullName") | not)' \
  'Lookup returns maskedName and status without exposing balance or full name'

request GET "$BASE_URL/api/wallets/lookup?walletNo=01999999999" '' -b "$CUST1_COOKIE"
assert_status 404 "$HTTP_CODE" 'Unknown wallet lookup returns 404'

request GET "$BASE_URL/api/wallets/lookup?walletNo=12" '' -b "$CUST1_COOKIE"
assert_status 400 "$HTTP_CODE" 'Too-short walletNo query fails validation'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 3 wallet test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
