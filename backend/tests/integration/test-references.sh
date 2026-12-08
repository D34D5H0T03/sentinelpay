#!/usr/bin/env bash
# SentinelPay Stage 3 reference endpoint integration tests.
# Run from any directory with: bash backend/tests/integration/test-references.sh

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
CUSTOMER_COOKIE="$TMP_DIR/customer.cookies"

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

printf '\nSentinelPay Stage 3 reference tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Authentication guard\n'
request GET "$BASE_URL/api/reference"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/reference is rejected'
assert_json '.error.code == "UNAUTHENTICATED"' 'Unauthenticated request returns UNAUTHENTICATED'

printf '\n[2] Authenticated reference payload\n'
LOGIN_PAYLOAD="$(jq -n --arg phone '01711111111' --arg password "$DEMO_PASSWORD" '{phone:$phone,password:$password}')"
request POST "$BASE_URL/api/auth/login" "$LOGIN_PAYLOAD" -c "$CUSTOMER_COOKIE"
if [[ "$HTTP_CODE" == "429" ]]; then
  echo "ERROR: Login rate limiter triggered (429). Restart the API server to reset the in-memory limiter and re-run." >&2
  exit 2
fi
assert_status 200 "$HTTP_CODE" 'Demo customer logs in (run npm run seed:users first if this fails)'

request GET "$BASE_URL/api/reference" '' -b "$CUSTOMER_COOKIE"
assert_status 200 "$HTTP_CODE" 'Authenticated user can fetch /api/reference'
assert_json '(.roles | length) == 5' 'Reference contains all 5 roles'
assert_json '(.walletTypes | length) == 2' 'Reference contains both wallet types'
assert_json '(.transactionTypes | length) == 6' 'Reference contains all 6 transaction types'
assert_json '(.feeRules | length) >= 2 and (.feeRules[0].feeFlat | type == "string") and (.feeRules[0].typeCode | type == "string")' 'Reference includes active fee rules with string money fields'
assert_json '(.riskRules | length) == 3 and (.riskRules[0].isActive | type == "boolean")' 'Reference includes all 3 risk rules with boolean isActive'
assert_json '(.enums.walletStatuses | index("ACTIVE") != null) and (.enums.limitTypes | index("PER_TXN") != null) and (.enums.supportRequestTypes | index("TRANSACTION_REVERSAL") != null) and (.enums.supportRequestStatuses | index("OPEN") != null)' 'Reference includes enum lists'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 3 reference test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
