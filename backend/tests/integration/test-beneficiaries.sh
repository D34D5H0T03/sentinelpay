#!/usr/bin/env bash
# SentinelPay Stage 6 beneficiaries CRUD integration tests.
# Run from any directory with: bash backend/tests/integration/test-beneficiaries.sh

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
AGENT_COOKIE="$TMP_DIR/agent.cookies"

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

printf '\nSentinelPay Stage 6 beneficiaries tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Auth, role guards, and ephemeral customers\n'
request GET "$BASE_URL/api/beneficiaries"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/beneficiaries is rejected'

SUFFIX_A="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
SUFFIX_B="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$(((RANDOM + 41) % 1000))")"
PHONE_A="018${SUFFIX_A}"
PHONE_B="019${SUFFIX_B}"
TEST_PW='Stage6BenPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_A" --arg pw "$TEST_PW" '{fullName:"Ben Owner A", phone:$p, dateOfBirth:"1999-04-12", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_B" --arg pw "$TEST_PW" '{fullName:"Ben Target B", phone:$p, dateOfBirth:"2000-08-20", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer B ($PHONE_B)"

login_user "$PHONE_A" "$TEST_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$TEST_PW" "$CUST_B_COOKIE" 'Customer B'
login_user '01733333333' "$DEMO_PASSWORD" "$AGENT_COOKIE" 'Demo Agent'

request GET "$BASE_URL/api/beneficiaries" '' -b "$AGENT_COOKIE"
assert_status 403 "$HTTP_CODE" 'Agent cannot access customer beneficiaries'

request GET "$BASE_URL/api/beneficiaries" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'New customer starts with empty beneficiaries list'
assert_json 'type == "array" and length == 0' 'Empty array returned'

printf '\n[2] Create, self-wallet, duplicate, and unknown wallet checks\n'
request POST "$BASE_URL/api/beneficiaries" '{"nickname":"Ghost","walletNo":"01900000000"}' -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Unknown walletNo returns 422'
assert_json '.error.code == "DESTINATION_NOT_FOUND"' 'Unknown walletNo uses DESTINATION_NOT_FOUND'

request POST "$BASE_URL/api/beneficiaries" "$(jq -n --arg w "$PHONE_B" '{nickname:"Partner B",walletNo:$w}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Create beneficiary for Customer B'
assert_json '.nickname == "Partner B" and .walletNo == $w and .holderName == "Ben Target B"' 'Created beneficiary includes nickname, walletNo, and holderName' --arg w "$PHONE_B"
BEN_ID="$(jq -r '.beneficiaryId' "$BODY_FILE")"

request POST "$BASE_URL/api/beneficiaries" "$(jq -n --arg w "$PHONE_B" '{nickname:"Duplicate",walletNo:$w}')" -b "$CUST_A_COOKIE"
assert_status 409 "$HTTP_CODE" 'Duplicate (owner, wallet) beneficiary returns 409'
assert_json '.error.code == "CONFLICT"' 'Duplicate beneficiary uses CONFLICT'

request POST "$BASE_URL/api/beneficiaries" "$(jq -n --arg w "$PHONE_A" '{nickname:"My Main Wallet",walletNo:$w}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Self-wallet beneficiary is allowed'
SELF_BEN_ID="$(jq -r '.beneficiaryId' "$BODY_FILE")"

request GET "$BASE_URL/api/beneficiaries" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'List beneficiaries returns both saved entries'
assert_json 'length == 2' 'Customer A has 2 beneficiaries'

request GET "$BASE_URL/api/beneficiaries" '' -b "$CUST_B_COOKIE"
assert_json 'length == 0' 'Customer B does not see Customer A beneficiaries'

printf '\n[3] Update, cross-owner 404 isolation, and delete\n'
request PATCH "$BASE_URL/api/beneficiaries/$BEN_ID" '{"nickname":"Renamed B"}' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Owner updates beneficiary nickname'
assert_json '.nickname == "Renamed B" and .beneficiaryId == $id' 'Updated nickname returned' --argjson id "$BEN_ID"

request PATCH "$BASE_URL/api/beneficiaries/$BEN_ID" '{"nickname":"Renamed B"}' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Updating with identical nickname still succeeds cleanly'

request PATCH "$BASE_URL/api/beneficiaries/$BEN_ID" '{"nickname":"Hijack"}' -b "$CUST_B_COOKIE"
assert_status 404 "$HTTP_CODE" 'Another customer updating beneficiary gets 404'
assert_json '.error.code == "NOT_FOUND"' 'Cross-owner update returns NOT_FOUND'

request DELETE "$BASE_URL/api/beneficiaries/$BEN_ID" '' -b "$CUST_B_COOKIE"
assert_status 404 "$HTTP_CODE" 'Another customer deleting beneficiary gets 404'

request DELETE "$BASE_URL/api/beneficiaries/$BEN_ID" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Owner deletes beneficiary'
assert_json '.deleted == true' 'Delete response confirms deletion'

request DELETE "$BASE_URL/api/beneficiaries/$SELF_BEN_ID" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Owner deletes self-wallet beneficiary'

request DELETE "$BASE_URL/api/beneficiaries/$BEN_ID" '' -b "$CUST_A_COOKIE"
assert_status 404 "$HTTP_CODE" 'Deleting already-removed beneficiary returns 404'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 6 beneficiaries test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
