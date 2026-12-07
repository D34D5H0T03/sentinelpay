#!/usr/bin/env bash
# SentinelPay Stage 9C fraud cases, timeline events, closing, and stats integration tests.
# Run from any directory with: bash backend/tests/integration/test-fraud-cases.sh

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
ANALYST_COOKIE="$TMP_DIR/analyst.cookies"
AGENT_COOKIE="$TMP_DIR/agent.cookies"
CUST1_COOKIE="$TMP_DIR/cust1.cookies"
CUST2_COOKIE="$TMP_DIR/cust2.cookies"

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
    echo "ERROR: Login rate limiter triggered (429) while logging in as $label." >&2
    exit 1
  fi
  assert_status "200" "$HTTP_CODE" "Login as $label"
}

uuid() {
  node -e 'process.stdout.write(crypto.randomUUID())'
}

printf '=== SentinelPay Stage 9C Fraud Cases & Analytics Integration Tests ===\n'
printf 'Target: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health" ""
assert_status "200" "$HTTP_CODE" "Health check reachable"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: Backend server is not reachable at $BASE_URL." >&2
  exit 1
fi

TS_TAIL="$(printf '%05d' "$(( $(date +%s) % 100000 ))")"
PID_TAIL="$(printf '%02d' "$(( $$ % 100 ))")"
UNIQ="${TS_TAIL}${PID_TAIL}"

CUST1_PHONE="0187${UNIQ}"
CUST2_PHONE="0198${UNIQ}"
EPH_PASS="CasesTestPass123!"

printf '\n1. Logging in and generating two isolated alerts for case workflows\n'
login_as "01700000000" "$DEMO_PASSWORD" "$ADMIN_COOKIE" "Demo Admin"
ADMIN_USER_ID="$(jq -r '.id' "$BODY_FILE")"
login_as "01700000001" "$DEMO_PASSWORD" "$ANALYST_COOKIE" "Demo Fraud Analyst"
ANALYST_USER_ID="$(jq -r '.id' "$BODY_FILE")"
login_as "01733333333" "$DEMO_PASSWORD" "$AGENT_COOKIE" "Demo Agent"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$CUST1_PHONE" --arg pw "$EPH_PASS" '{fullName:"Case Suspect One",phone:$p,dateOfBirth:"1995-01-12",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered Case Suspect 1"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$CUST2_PHONE" --arg pw "$EPH_PASS" '{fullName:"Case Suspect Two",phone:$p,dateOfBirth:"1996-02-14",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered Case Suspect 2"

login_as "$CUST1_PHONE" "$EPH_PASS" "$CUST1_COOKIE" "Case Suspect 1"
login_as "$CUST2_PHONE" "$EPH_PASS" "$CUST2_COOKIE" "Case Suspect 2"

request GET "$BASE_URL/api/wallets" "" -b "$CUST1_COOKIE"
CUST1_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
request GET "$BASE_URL/api/wallets" "" -b "$CUST2_COOKIE"
CUST2_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

request POST "$BASE_URL/api/admin/float-load" \
  "$(jq -nc --arg k "$(uuid)" '{agentWalletNo:"AG-DHK-001",amount:"20000.00",idempotencyKey:$k}')" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Float loaded onto AG-DHK-001"

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$CUST1_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"3000.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Funded Suspect 1 for rapid in-out"
request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$CUST1_WALLET_ID" --arg tw "01722222222" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"2850.00",note:"Rapid 1",idempotencyKey:$k}')" -b "$CUST1_COOKIE"
assert_status "201" "$HTTP_CODE" "Suspect 1 triggered RAPID_IN_OUT"

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$CUST2_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"3000.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Funded Suspect 2 for rapid in-out"
request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$CUST2_WALLET_ID" --arg tw "01722222222" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"2850.00",note:"Rapid 2",idempotencyKey:$k}')" -b "$CUST2_COOKIE"
assert_status "201" "$HTTP_CODE" "Suspect 2 triggered RAPID_IN_OUT"

request POST "$BASE_URL/api/fraud/run" "{}" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Fraud engine run completed"
assert_json '.alertsCreated >= 2' "At least 2 alerts created for new suspects"

request GET "$BASE_URL/api/fraud/alerts?status=OPEN&search=${CUST1_PHONE}" "" -b "$ANALYST_COOKIE"
ALERT1_ID="$(jq -r '.items[0].alertId' "$BODY_FILE")"
request GET "$BASE_URL/api/fraud/alerts?status=OPEN&search=${CUST2_PHONE}" "" -b "$ANALYST_COOKIE"
ALERT2_ID="$(jq -r '.items[0].alertId' "$BODY_FILE")"

printf '\n2. Verifying RBAC guards on /api/fraud/cases and /api/fraud/stats\n'
request GET "$BASE_URL/api/fraud/cases" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated GET /api/fraud/cases returns 401"

request GET "$BASE_URL/api/fraud/stats" "" -b "$CUST1_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from GET /api/fraud/stats (403)"

request POST "$BASE_URL/api/fraud/cases" \
  "$(jq -nc --argjson a "$ALERT1_ID" '{alertIds:[$a]}')" -b "$ADMIN_COOKIE"
assert_status "403" "$HTTP_CODE" "Admin blocked from opening case directly (403 separation of duties)"

printf '\n3. Opening Case 1, testing IN_CASE lock, assignment, and timeline events\n'
request POST "$BASE_URL/api/fraud/cases" \
  "$(jq -nc --argjson a "$ALERT1_ID" '{alertIds:[$a],note:"Suspected rapid cash-out mule"}')" -b "$ANALYST_COOKIE"
assert_status "201" "$HTTP_CODE" "Analyst opened Case 1 from Alert 1 (201)"
assert_json '(.caseNo | startswith("CASE-")) and .status == "OPEN" and .alertCount == 1 and .alerts[0].status == "IN_CASE" and (.events | length == 1)' \
  "Case 1 initialized as OPEN with IN_CASE alert and opening NOTE event"
CASE1_ID="$(jq -r '.caseId' "$BODY_FILE")"
CASE1_NO="$(jq -r '.caseNo' "$BODY_FILE")"

request PATCH "$BASE_URL/api/fraud/alerts/$ALERT1_ID" '{"status":"DISMISSED","reason":"Should be blocked"}' -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Direct dismissal blocked while alert is IN_CASE (409 CONFLICT)"

request POST "$BASE_URL/api/fraud/cases" \
  "$(jq -nc --argjson a "$ALERT1_ID" '{alertIds:[$a]}')" -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Cannot attach IN_CASE alert to another case (409 CONFLICT)"

request PATCH "$BASE_URL/api/fraud/cases/$CASE1_ID" \
  "$(jq -nc --argjson uid "$ADMIN_USER_ID" '{assignedAnalystId:$uid}')" -b "$ANALYST_COOKIE"
assert_status "400" "$HTTP_CODE" "Assigning non-analyst user fails validation (400)"

request PATCH "$BASE_URL/api/fraud/cases/$CASE1_ID" \
  "$(jq -nc --argjson uid "$ANALYST_USER_ID" '{assignedAnalystId:$uid,status:"INVESTIGATING"}')" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst assigned Case 1 and moved status to INVESTIGATING"
assert_json '.assignedAnalystId == $uid and .status == "INVESTIGATING" and (.events | length == 3)' \
  "Case 1 updated and appended ASSIGNED + STATUS_CHANGE events" --argjson uid "$ANALYST_USER_ID"

request POST "$BASE_URL/api/fraud/cases/$CASE1_ID/events" \
  '{"body":"Called customer; phone unanswered after 3 attempts."}' -b "$ANALYST_COOKIE"
assert_status "201" "$HTTP_CODE" "Analyst appended investigation NOTE event (201)"
assert_json '.eventType == "NOTE"' "Created timeline event has type NOTE"

request GET "$BASE_URL/api/fraud/cases?status=INVESTIGATING&search=${CASE1_NO}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin reads filtered case list"
assert_json '(.items | length == 1) and .items[0].caseId == $cid and (.items[0].alertIds | index($aid) != null)' \
  "Case list filters cleanly and includes batch-loaded alertIds" --argjson cid "$CASE1_ID" --argjson aid "$ALERT1_ID"

printf '\n4. Closing cases with CONFIRMED_FRAUD and FALSE_POSITIVE and checking post-close guards\n'
request POST "$BASE_URL/api/fraud/cases/$CASE1_ID/close" \
  '{"outcome":"CONFIRMED_FRAUD","note":"Confirmed pass-through fraud pattern"}' -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst closed Case 1 as CONFIRMED_FRAUD"
assert_json '.status == "CLOSED" and .outcome == "CONFIRMED_FRAUD" and .closedAt != null and .alerts[0].status == "CONFIRMED"' \
  "Closing with CONFIRMED_FRAUD transitioned Alert 1 to CONFIRMED"

request POST "$BASE_URL/api/fraud/cases/$CASE1_ID/close" \
  '{"outcome":"FALSE_POSITIVE"}' -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Closing an already CLOSED case returns 409 CASE_ALREADY_CLOSED"
assert_json '.error.code == "CASE_ALREADY_CLOSED"' "Error code is CASE_ALREADY_CLOSED"

request PATCH "$BASE_URL/api/fraud/cases/$CASE1_ID" '{"status":"OPEN"}' -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Editing a CLOSED case returns 409 CASE_ALREADY_CLOSED"

request POST "$BASE_URL/api/fraud/cases/$CASE1_ID/events" '{"body":"Late note"}' -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Adding event to CLOSED case returns 409 CASE_ALREADY_CLOSED"

request POST "$BASE_URL/api/fraud/cases" \
  "$(jq -nc --argjson a "$ALERT2_ID" '{alertIds:[$a]}')" -b "$ANALYST_COOKIE"
assert_status "201" "$HTTP_CODE" "Analyst opened Case 2 from Alert 2"
CASE2_ID="$(jq -r '.caseId' "$BODY_FILE")"

request POST "$BASE_URL/api/fraud/cases/$CASE2_ID/close" \
  '{"outcome":"FALSE_POSITIVE","note":"Verified gift transfer"}' -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst closed Case 2 as FALSE_POSITIVE"
assert_json '.status == "CLOSED" and .alerts[0].status == "DISMISSED"' \
  "Closing with FALSE_POSITIVE transitioned Alert 2 to DISMISSED"

printf '\n5. Verifying /api/fraud/stats and FRAUD_CASE audit logs\n'
request GET "$BASE_URL/api/fraud/stats" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/fraud/stats accessible to Admin (200)"
assert_json '(.alertsByRule | length == 3) and (.alertsPerDay | length == 14) and (.falsePositiveRate | length == 3) and any(.analystWorkload[]; .analystId == $uid and .closedCases >= 1)' \
  "Fraud stats returns 3 rules, 14-day alert series, FP rates, and analyst closedCases workload" --argjson uid "$ANALYST_USER_ID"

request GET "$BASE_URL/api/audit-logs?entityType=FRAUD_CASE&entityId=${CASE1_ID}&page=1&pageSize=20" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Audit logs fetched for Case 1"
for act in CREATE_FRAUD_CASE UPDATE_FRAUD_CASE ADD_CASE_EVENT CLOSE_FRAUD_CASE; do
  assert_json 'any(.items[]; .action == $act)' "Audit log contains $act" --arg act "$act"
done

printf '\n'
printf '%s\n' '----------------------------------------'
printf 'Passed: %d\n' "$PASS_COUNT"
printf 'Failed: %d\n' "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
