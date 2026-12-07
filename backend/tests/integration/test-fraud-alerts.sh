#!/usr/bin/env bash
# SentinelPay Stage 9B fraud rule runner & alerts queue integration tests.
# Run from any directory with: bash backend/tests/integration/test-fraud-alerts.sh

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
SUSPECT1_COOKIE="$TMP_DIR/suspect1.cookies"
SUSPECT2_COOKIE="$TMP_DIR/suspect2.cookies"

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

printf '=== SentinelPay Stage 9B Fraud Alerts Integration Tests ===\n'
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

SUSPECT1_PHONE="0185${UNIQ}"
SUSPECT2_PHONE="0196${UNIQ}"
EPH_PASS="FraudTestPass123!"

printf '\n1. Logging in and registering isolated suspects\n'
login_as "01700000000" "$DEMO_PASSWORD" "$ADMIN_COOKIE" "Demo Admin"
login_as "01700000001" "$DEMO_PASSWORD" "$ANALYST_COOKIE" "Demo Fraud Analyst"
login_as "01733333333" "$DEMO_PASSWORD" "$AGENT_COOKIE" "Demo Agent"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$SUSPECT1_PHONE" --arg pw "$EPH_PASS" '{fullName:"Velocity Suspect",phone:$p,dateOfBirth:"1995-02-10",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered Velocity suspect"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$SUSPECT2_PHONE" --arg pw "$EPH_PASS" '{fullName:"Rapid Suspect",phone:$p,dateOfBirth:"1994-05-12",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered Rapid In-Out suspect"

login_as "$SUSPECT1_PHONE" "$EPH_PASS" "$SUSPECT1_COOKIE" "Suspect 1"
login_as "$SUSPECT2_PHONE" "$EPH_PASS" "$SUSPECT2_COOKIE" "Suspect 2"

request GET "$BASE_URL/api/wallets" "" -b "$SUSPECT1_COOKIE"
SUSPECT1_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
request GET "$BASE_URL/api/wallets" "" -b "$SUSPECT2_COOKIE"
SUSPECT2_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

printf '\n2. Checking RBAC guards on /api/fraud/run and /api/fraud/alerts\n'
request POST "$BASE_URL/api/fraud/run" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated POST /api/fraud/run returns 401"

request GET "$BASE_URL/api/fraud/alerts" ""
assert_status "401" "$HTTP_CODE" "Unauthenticated GET /api/fraud/alerts returns 401"

request POST "$BASE_URL/api/fraud/run" "{}" -b "$SUSPECT1_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from POST /api/fraud/run (403)"

request GET "$BASE_URL/api/fraud/alerts" "" -b "$SUSPECT1_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from GET /api/fraud/alerts (403)"

printf '\n3. Generating fresh VELOCITY and RAPID_IN_OUT traffic\n'
request POST "$BASE_URL/api/admin/float-load" \
  "$(jq -nc --arg k "$(uuid)" '{agentWalletNo:"AG-DHK-001",amount:"30000.00",idempotencyKey:$k}')" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Float loaded onto AG-DHK-001"

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$SUSPECT1_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"5000.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Cashed in 5000.00 to Velocity suspect"

for i in 1 2 3 4 5 6; do
  request POST "$BASE_URL/api/transactions/send" \
    "$(jq -nc --argjson fw "$SUSPECT1_WALLET_ID" --arg tw "01722222222" --arg k "$(uuid)" --argjson n "$i" \
      '{fromWalletId:$fw,toWalletNo:$tw,amount:"50.00",note:("Velocity burst #" + ($n|tostring)),idempotencyKey:$k}')" -b "$SUSPECT1_COOKIE"
  assert_status "201" "$HTTP_CODE" "Velocity burst transfer #$i completed"
done

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$SUSPECT2_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"4000.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Cashed in 4000.00 to Rapid In-Out suspect"

request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$SUSPECT2_WALLET_ID" --arg tw "01722222222" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"3800.00",note:"Rapid outflow test",idempotencyKey:$k}')" -b "$SUSPECT2_COOKIE"
assert_status "201" "$HTTP_CODE" "Rapid outflow transfer completed (3800/4000 = 95%)"

printf '\n4. Running fraud rules and verifying deduplication and alert context\n'
request POST "$BASE_URL/api/fraud/run" "" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst triggers POST /api/fraud/run with empty body"
assert_json '.alertsCreated >= 2' "First run created alerts for new suspects"

request POST "$BASE_URL/api/fraud/run" "{}" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin re-runs POST /api/fraud/run"
assert_json '.alertsCreated == 0' "Second run created 0 duplicate alerts"

request GET "$BASE_URL/api/fraud/alerts?rule=VELOCITY&severity=MEDIUM&status=OPEN&search=${SUSPECT1_PHONE}" "" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/fraud/alerts filters VELOCITY alert for Suspect 1"
assert_json '(.items | length == 1) and (.items[0].walletNo == $p) and (.items[0].ruleCode == "VELOCITY")' \
  "Exactly one OPEN VELOCITY alert found for Suspect 1" --arg p "$SUSPECT1_PHONE"
ALERT1_ID="$(jq -r '.items[0].alertId' "$BODY_FILE")"
ALERT1_TXN_ID="$(jq -r '.items[0].triggeringTransactionId' "$BODY_FILE")"

request GET "$BASE_URL/api/fraud/alerts?rule=RAPID_IN_OUT&severity=HIGH&status=OPEN&search=${SUSPECT2_PHONE}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin reads GET /api/fraud/alerts for Suspect 2"
assert_json '(.items | length == 1) and (.items[0].walletNo == $p) and (.items[0].ruleCode == "RAPID_IN_OUT")' \
  "Exactly one OPEN RAPID_IN_OUT alert found for Suspect 2" --arg p "$SUSPECT2_PHONE"
ALERT2_ID="$(jq -r '.items[0].alertId' "$BODY_FILE")"

request GET "$BASE_URL/api/fraud/alerts/$ALERT1_ID" "" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "GET /api/fraud/alerts/:id returns full alert context"
assert_json '(.ruleParams.window_minutes | length > 0) and (.ruleParams.max_transfers | length > 0) and .wallet.walletNo == $p and (.windowTransactions | length >= 6)' \
  "Alert detail includes ruleParams, wallet snapshot, and >= 6 windowTransactions" --arg p "$SUSPECT1_PHONE"

request GET "$BASE_URL/api/fraud/alerts/99999999" "" -b "$ANALYST_COOKIE"
assert_status "404" "$HTTP_CODE" "Nonexistent alert returns 404"

request GET "$BASE_URL/api/transactions/$ALERT1_TXN_ID" "" -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Fraud analyst can view receipt for alerted wallet transaction"

printf '\n5. Testing alert dismissal, confirmation, guards, and audit logs\n'
request PATCH "$BASE_URL/api/fraud/alerts/$ALERT1_ID" '{"status":"DISMISSED","reason":"Admin should be forbidden"}' -b "$ADMIN_COOKIE"
assert_status "403" "$HTTP_CODE" "Admin blocked from resolving alert directly (403 separation of duties)"

request PATCH "$BASE_URL/api/fraud/alerts/$ALERT1_ID" '{"status":"DISMISSED"}' -b "$ANALYST_COOKIE"
assert_status "400" "$HTTP_CODE" "Dismissing without reason fails Zod validation (400)"

request PATCH "$BASE_URL/api/fraud/alerts/$ALERT1_ID" '{"status":"DISMISSED","reason":"Known payroll disbursement burst"}' -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst dismisses Alert 1 with reason (200)"
assert_json '.status == "DISMISSED"' "Alert 1 status is DISMISSED"

request PATCH "$BASE_URL/api/fraud/alerts/$ALERT1_ID" '{"status":"CONFIRMED"}' -b "$ANALYST_COOKIE"
assert_status "409" "$HTTP_CODE" "Already dismissed alert cannot be updated again (409 CONFLICT)"

request PATCH "$BASE_URL/api/fraud/alerts/$ALERT2_ID" '{"status":"CONFIRMED"}' -b "$ANALYST_COOKIE"
assert_status "200" "$HTTP_CODE" "Analyst confirms Alert 2 without mandatory reason (200)"
assert_json '.status == "CONFIRMED"' "Alert 2 status is CONFIRMED"

request GET "$BASE_URL/api/audit-logs?action=RUN_FRAUD_RULES&page=1&pageSize=10" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Audit log lists RUN_FRAUD_RULES"
assert_json '(.items | length >= 1)' "At least one RUN_FRAUD_RULES audit entry exists"

request GET "$BASE_URL/api/audit-logs?action=UPDATE_ALERT_STATUS&entityType=RISK_ALERT&entityId=${ALERT1_ID}" "" -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Audit log lists UPDATE_ALERT_STATUS for Alert 1"
assert_json '(.items | length == 1) and .items[0].newValues.status == "DISMISSED" and .items[0].newValues.reason == "Known payroll disbursement burst"' \
  "Audit row records DISMISSED status and dismissal reason"

printf '\n'
printf '%s\n' '----------------------------------------'
printf 'Passed: %d\n' "$PASS_COUNT"
printf 'Failed: %d\n' "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
