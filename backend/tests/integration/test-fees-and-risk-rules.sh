#!/usr/bin/env bash
# SentinelPay Stage 7B fee rules & risk rules integration tests.
# Run from any directory with: bash backend/tests/integration/test-fees-and-risk-rules.sh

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
ANALYST_COOKIE="$TMP_DIR/analyst.cookies"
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

printf '\nSentinelPay Stage 7B fee-rules & risk-rules tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Auth and role guards\n'
request GET "$BASE_URL/api/admin/fee-rules"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/admin/fee-rules rejected'
request GET "$BASE_URL/api/risk-rules"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/risk-rules rejected'

login_demo '01700000000' "$ADMIN_COOKIE" 'Admin'
login_demo '01700000001' "$ANALYST_COOKIE" 'Fraud Analyst'
login_demo '01711111111' "$CUST_COOKIE" 'Customer 1'

request GET "$BASE_URL/api/admin/fee-rules" '' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot access admin fee rules'
request GET "$BASE_URL/api/risk-rules" '' -b "$CUST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access risk rules'
request PATCH "$BASE_URL/api/risk-rules/1" '{"isActive":false}' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot mutate risk rules'
request PUT "$BASE_URL/api/risk-rules/1/params" '{"params":{"window_minutes":"15","max_transfers":"5"}}' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot mutate risk rule params'

printf '\n[2] Fee rules CRUD, overlap rejection, and auditing\n'
request GET "$BASE_URL/api/admin/fee-rules" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin lists fee rules'
assert_json 'type == "array" and length >= 2' 'Fee rules list returns seeded rules'

# Overlapping SEND_MONEY bracket (1..25000 from 2026-01-01..open already exists)
request POST "$BASE_URL/api/admin/fee-rules" \
  '{"typeCode":"SEND_MONEY","minAmount":"10000.00","maxAmount":"30000.00","feeFlat":"10.00","feePercent":"0.00000","effectiveFrom":"2026-06-01","effectiveTo":null}' \
  -b "$ADMIN_COOKIE"
assert_status 409 "$HTTP_CODE" 'Overlapping SEND_MONEY amount + date range returns 409'
assert_json '.error.code == "CONFLICT"' 'Overlap error uses CONFLICT'

# Non-overlapping upper SEND_MONEY tier (25000.01..50000.00) succeeds
request POST "$BASE_URL/api/admin/fee-rules" \
  '{"typeCode":"SEND_MONEY","minAmount":"25000.01","maxAmount":"50000.00","feeFlat":"10.00","feePercent":"0.00000","effectiveFrom":"2026-06-01","effectiveTo":"2026-12-31"}' \
  -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Non-overlapping upper tier fee rule created'
CREATED_FEE_ID="$(jq -r '.feeRuleId' "$BODY_FILE")"

# Updating created rule to overlap 1..25000 fails with 409
request PATCH "$BASE_URL/api/admin/fee-rules/$CREATED_FEE_ID" '{"minAmount":"20000.00"}' -b "$ADMIN_COOKIE"
assert_status 409 "$HTTP_CODE" 'Updating fee rule into an overlap returns 409'

# Valid PATCH succeeds and is audited
request PATCH "$BASE_URL/api/admin/fee-rules/$CREATED_FEE_ID" '{"feeFlat":"12.50"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Updating feeFlat succeeds'
assert_json '.feeFlat == "12.50"' 'Updated feeFlat returned'

# Delete created rule and verify audit logs
request DELETE "$BASE_URL/api/admin/fee-rules/$CREATED_FEE_ID" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Deleting temporary fee rule succeeds'
assert_json '.deleted == true' 'Delete response confirms deletion'

request GET "$BASE_URL/api/audit-logs?entityType=FEE_RULE&pageSize=10" '' -b "$ADMIN_COOKIE"
assert_json '(.items | any(.action == "CREATE_FEE_RULE" and .entityId == $id)) and (.items | any(.action == "UPDATE_FEE_RULE" and .entityId == $id)) and (.items | any(.action == "DELETE_FEE_RULE" and .entityId == $id))' \
  'CREATE, UPDATE, and DELETE fee rule audit records written' --argjson id "$CREATED_FEE_ID"

printf '\n[3] Risk rules and transactional params replacement\n'
request GET "$BASE_URL/api/risk-rules" '' -b "$ANALYST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fraud analyst reads risk rules'
assert_json 'length == 3 and (.[0].params | type == "object")' 'All 3 risk rules returned with params maps'

RULE_1_ORIG_ACTIVE="$(jq -r '.[] | select(.ruleId == 1) | .isActive' "$BODY_FILE")"
RULE_1_ORIG_SEVERITY="$(jq -r '.[] | select(.ruleId == 1) | .severity' "$BODY_FILE")"

request GET "$BASE_URL/api/risk-rules/1/params" '' -b "$ANALYST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fraud analyst reads rule 1 params'
assert_json '.window_minutes == "10" and .max_transfers == "5"' 'Rule 1 has expected initial VELOCITY params'

request PATCH "$BASE_URL/api/risk-rules/1" '{"isActive":false,"severity":"HIGH"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin updates risk rule active flag and severity'
assert_json '.isActive == false and .severity == "HIGH"' 'Updated rule reflects changes'

request PUT "$BASE_URL/api/risk-rules/1/params" '{"params":{"window_minutes":"15","max_transfers":"7"}}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin replaces risk rule params atomically'
assert_json '.window_minutes == "15" and .max_transfers == "7"' 'Replaced params returned'

# Restore original rule 1 values and params
request PATCH "$BASE_URL/api/risk-rules/1" "$(jq -n --argjson act "$RULE_1_ORIG_ACTIVE" --arg sev "$RULE_1_ORIG_SEVERITY" '{isActive:$act,severity:$sev}')" -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Restored original risk rule active flag and severity'
request PUT "$BASE_URL/api/risk-rules/1/params" '{"params":{"window_minutes":"10","max_transfers":"5"}}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Restored original risk rule params'

request GET "$BASE_URL/api/audit-logs?entityType=RISK_RULE&pageSize=10" '' -b "$ADMIN_COOKIE"
assert_json '(.items | any(.action == "UPDATE_RISK_RULE" and .entityId == 1)) and (.items | any(.action == "REPLACE_RISK_RULE_PARAMS" and .entityId == 1))' \
  'Risk rule mutations recorded in audit_logs'

printf '\n%s\n' '----------------------------------------'
printf 'Stage 7B fees & risk-rules results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
