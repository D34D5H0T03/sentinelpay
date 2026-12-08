#!/usr/bin/env bash
# SentinelPay Stage 6 extra wallets and user profile CRUD integration tests.
# Run from any directory with: bash backend/tests/integration/test-customer-crud.sh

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

CUST_A_COOKIE="$TMP_DIR/cust_a.cookies"
CUST_B_COOKIE="$TMP_DIR/cust_b.cookies"
ADMIN_COOKIE="$TMP_DIR/admin.cookies"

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

printf '\nSentinelPay Stage 6 wallets & profile CRUD tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision ephemeral customers and login\n'
SUFFIX_A="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
SUFFIX_B="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$(((RANDOM + 53) % 1000))")"
PHONE_A="016${SUFFIX_A}"
PHONE_B="015${SUFFIX_B}"
OLD_PW='Stage6OldPass123!'
NEW_PW='Stage6NewPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_A" --arg pw "$OLD_PW" '{fullName:"Stage Six Customer A", phone:$p, dateOfBirth:"1999-04-12", address:"Mirpur, Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_B" --arg pw "$OLD_PW" '{fullName:"Stage Six Customer B", phone:$p, dateOfBirth:"2000-05-10", address:"Uttara, Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer B ($PHONE_B)"

login_user "$PHONE_A" "$OLD_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$OLD_PW" "$CUST_B_COOKIE" 'Customer B'
login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Demo Admin'

printf '\n[2] Open additional personal wallet (POST /api/wallets)\n'
request POST "$BASE_URL/api/wallets" '{"label":"Emergency Savings"}' -b "$ADMIN_COOKIE"
assert_status 403 "$HTTP_CODE" 'Admin without CUSTOMER role cannot open personal wallet'

request POST "$BASE_URL/api/wallets" '{"label":"Emergency Savings"}' -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A opens second personal wallet'
assert_json '.label == "Emergency Savings" and .balance == "0.00" and .walletType == "PERSONAL" and (.walletNo | test("^W[0-9]{8}$"))' \
  'Opened wallet has W+8-digit number, PERSONAL type, and 0.00 balance'
EXTRA_WALLET_ID="$(jq -r '.walletId' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets/$EXTRA_WALLET_ID" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Newly opened wallet has detail and default UNVERIFIED tier limits'
assert_json '.limits.perTxn.max == "5000.00" and .limits.daily.max == "10000.00" and .limits.monthly.max == "30000.00"' \
  'Default UNVERIFIED PER_TXN, DAILY, and MONTHLY global limits applied'

request GET "$BASE_URL/api/wallets" '' -b "$CUST_A_COOKIE"
assert_json 'length == 2' 'Customer A now lists 2 wallets'

printf '\n[3] Rename wallet label (PATCH /api/wallets/:id)\n'
request PATCH "$BASE_URL/api/wallets/$EXTRA_WALLET_ID" '{"label":"Rainy Day Fund"}' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer A renames own wallet'
assert_json '.label == "Rainy Day Fund"' 'Renamed wallet returns updated label'

request PATCH "$BASE_URL/api/wallets/$EXTRA_WALLET_ID" '{"label":"Hijacked"}' -b "$CUST_B_COOKIE"
assert_status 404 "$HTTP_CODE" 'Customer B renaming Customer A wallet returns 404'
assert_json '.error.code == "NOT_FOUND"' 'Cross-owner rename returns NOT_FOUND'

printf '\n[4] Profile update (PATCH /api/me)\n'
UNIQUE_EMAIL="stage6_${SUFFIX_A}@example.com"
request PATCH "$BASE_URL/api/me" "$(jq -n --arg e "$UNIQUE_EMAIL" '{address:"Dhanmondi-27, Dhaka",email:$e}')" -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer A updates address and email'
assert_json '.email == $e and .holder.address == "Dhanmondi-27, Dhaka"' 'Updated profile reflects new email and address' --arg e "$UNIQUE_EMAIL"

request PATCH "$BASE_URL/api/me" "$(jq -n --arg e "$UNIQUE_EMAIL" '{email:$e}')" -b "$CUST_B_COOKIE"
assert_status 409 "$HTTP_CODE" 'Duplicate email returns 409'
assert_json '.error.code == "CONFLICT"' 'Duplicate email uses CONFLICT'

request PATCH "$BASE_URL/api/me" '{"email":""}' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Clearing email with empty string normalizes to null'
assert_json '.email == null' 'Cleared email stored as null'

request PATCH "$BASE_URL/api/me" '{"address":"Staff Address"}' -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Staff user without holder row cannot set address'
assert_json '.error.code == "VALIDATION_ERROR"' 'Staff address update returns VALIDATION_ERROR'

printf '\n[5] Password change (PATCH /api/me/password)\n'
request PATCH "$BASE_URL/api/me/password" "$(jq -n --arg new "$NEW_PW" '{currentPassword:"WrongPass123!",newPassword:$new}')" -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Wrong current password returns 400 (does not trigger 401 logout)'
assert_json '.error.code == "VALIDATION_ERROR"' 'Wrong current password returns VALIDATION_ERROR'

request PATCH "$BASE_URL/api/me/password" "$(jq -n --arg cur "$OLD_PW" '{currentPassword:$cur,newPassword:$cur}')" -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Reusing identical password is rejected'

request PATCH "$BASE_URL/api/me/password" "$(jq -n --arg cur "$OLD_PW" --arg new "$NEW_PW" '{currentPassword:$cur,newPassword:$new}')" -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer A changes password successfully'

request POST "$BASE_URL/api/auth/login" "$(jq -n --arg p "$PHONE_A" --arg pw "$OLD_PW" '{phone:$p,password:$pw}')"
assert_status 401 "$HTTP_CODE" 'Old password no longer logs in'

login_user "$PHONE_A" "$NEW_PW" "$CUST_A_COOKIE" 'Customer A (new password)'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 6 wallets & profile test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
