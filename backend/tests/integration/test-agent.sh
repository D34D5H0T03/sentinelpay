#!/usr/bin/env bash
# SentinelPay Stage 5 agent flows and Section 1.6 demo storyline integration tests.
# Run from any directory with: bash backend/tests/integration/test-agent.sh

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

new_uuid() {
  node -e 'process.stdout.write(crypto.randomUUID())'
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

printf '\nSentinelPay Stage 5 agent & demo storyline tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision ephemeral customers and authenticate actors\n'
SUFFIX_A="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
SUFFIX_B="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$(((RANDOM + 29) % 1000))")"
PHONE_A="016${SUFFIX_A}"
PHONE_B="015${SUFFIX_B}"
TEST_PW='Stage5TestPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_A" --arg pw "$TEST_PW" '{fullName:"Stage Five One", phone:$p, dateOfBirth:"1999-04-12", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_B" --arg pw "$TEST_PW" '{fullName:"Stage Five Two", phone:$p, dateOfBirth:"2000-09-30", address:"Chattogram", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer B ($PHONE_B)"

login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Admin'
login_user '01733333333' "$DEMO_PASSWORD" "$AGENT_COOKIE" 'Agent'
login_user "$PHONE_A" "$TEST_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$TEST_PW" "$CUST_B_COOKIE" 'Customer B'

request GET "$BASE_URL/api/wallets" '' -b "$CUST_A_COOKIE"
WALLET_A_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
request GET "$BASE_URL/api/wallets" '' -b "$CUST_B_COOKIE"
WALLET_B_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

printf '\n[2] Role guards and customer lookup\n'
request GET "$BASE_URL/api/agent/dashboard" '' -b "$CUST_A_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access agent dashboard'

request GET "$BASE_URL/api/agent/customers/lookup?phone=$PHONE_A" '' -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent looks up Customer A by phone'
assert_json '.phone == $p and .maskedName == "St*** Fi*** On***" and .walletStatus == "ACTIVE" and (has("balance") | not) and (has("fullName") | not)' \
  'Lookup returns maskedName and walletStatus without leaking balance or fullName' --arg p "$PHONE_A"

request GET "$BASE_URL/api/agent/customers/lookup?phone=01733333333" '' -b "$AGENT_COOKIE"
assert_status 404 "$HTTP_CODE" 'Non-customer phone lookup returns 404'

printf '\n[3] Demo storyline through HTTP API (float load -> cash-in -> send -> cash-out)\n'
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"10000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin loads 10000.00 float to AG-DHK-001'

request GET "$BASE_URL/api/agent/dashboard" '' -b "$AGENT_COOKIE"
FLOAT_BEFORE_CASH_IN="$(jq -r '.floatBalance' "$BODY_FILE")"

CASH_IN_IK="$(new_uuid)"
request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg p "$PHONE_A" --arg ik "$CASH_IN_IK" '{phone:$p,amount:"5000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 201 "$HTTP_CODE" 'Agent cashes in 5000.00 to Customer A'
assert_json '.type == "CASH_IN" and .status == "COMPLETED" and .amount == "5000.00" and .fee == "0.00"' 'Cash-in receipt shows 5000.00 and 0.00 fee'
CASH_IN_ID="$(jq -r '.transactionId' "$BODY_FILE")"

request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg p "$PHONE_A" --arg ik "$CASH_IN_IK" '{phone:$p,amount:"5000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Duplicate cash-in idempotencyKey returns 200'
assert_json '.transactionId == $tid' 'Duplicate cash-in returns original transactionId' --argjson tid "$CASH_IN_ID"

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.balance == "5000.00"' 'Customer A balance is 5000.00 after cash-in'

# Send 1200.00 (5.00 fee) from Customer A to Customer B
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"1200.00",note:"Demo send",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A sends 1200.00 to Customer B'
assert_json '.fee == "5.00"' 'Send fee is 5.00'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.balance == "3795.00"' 'Customer A balance is 3795.00 after send'
request GET "$BASE_URL/api/wallets/$WALLET_B_ID" '' -b "$CUST_B_COOKIE"
assert_json '.balance == "1200.00"' 'Customer B balance is 1200.00 after send'

# Cash-out 1000.00 (1.85% = 18.50 fee) from Customer A via Agent
CASH_OUT_IK="$(new_uuid)"
request POST "$BASE_URL/api/agent/cash-out" "$(jq -n --arg p "$PHONE_A" --arg ik "$CASH_OUT_IK" '{phone:$p,amount:"1000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 201 "$HTTP_CODE" 'Agent cashes out 1000.00 from Customer A'
assert_json '.type == "CASH_OUT" and .status == "COMPLETED" and .amount == "1000.00" and .fee == "18.50"' 'Cash-out receipt shows 1000.00 and 18.50 fee (1.85%)'
CASH_OUT_ID="$(jq -r '.transactionId' "$BODY_FILE")"

request POST "$BASE_URL/api/agent/cash-out" "$(jq -n --arg p "$PHONE_A" --arg ik "$CASH_OUT_IK" '{phone:$p,amount:"1000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Duplicate cash-out idempotencyKey returns 200'
assert_json '.transactionId == $tid' 'Duplicate cash-out returns original transactionId' --argjson tid "$CASH_OUT_ID"

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.balance == "2776.50"' 'Customer A balance is 2776.50 (3795.00 - 1018.50)'

EXPECTED_FLOAT="$(node --input-type=module -e "
  import { addMoney, subtractMoney } from './src/lib/money.js';
  const afterIn = subtractMoney(process.argv[1], '5000.00');
  process.stdout.write(addMoney(afterIn, '1000.00'));
" "$FLOAT_BEFORE_CASH_IN")"

printf '\n[4] Agent error paths, dashboard, and history\n'
OVER_FLOAT="$(node --input-type=module -e "
  import { addMoney } from './src/lib/money.js';
  process.stdout.write(addMoney(process.argv[1], '500.00'));
" "$EXPECTED_FLOAT")"

request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg p "$PHONE_A" --arg amt "$OVER_FLOAT" --arg ik "$(new_uuid)" '{phone:$p,amount:$amt,idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 422 "$HTTP_CODE" 'Cash-in exceeding agent float returns 422'
assert_json '.error.code == "INSUFFICIENT_FUNDS"' 'Over-float cash-in returns INSUFFICIENT_FUNDS'

request POST "$BASE_URL/api/agent/cash-out" "$(jq -n --arg p "$PHONE_A" --arg ik "$(new_uuid)" '{phone:$p,amount:"3000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 422 "$HTTP_CODE" 'Cash-out exceeding customer balance returns 422'
assert_json '.error.code == "INSUFFICIENT_FUNDS"' 'Over-balance cash-out returns INSUFFICIENT_FUNDS'

request GET "$BASE_URL/api/agent/dashboard" '' -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent fetches dashboard'
assert_json '.floatBalance == $bal and (.recentTransactions | length <= 5) and .todayTxnCount >= 3' \
  'Agent dashboard floatBalance, todayTxnCount, and recentTransactions match' --arg bal "$EXPECTED_FLOAT"

request GET "$BASE_URL/api/agent/transactions?type=CASH_OUT&status=COMPLETED" '' -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent filters transaction history by CASH_OUT + COMPLETED'
assert_json '.total >= 1 and (.items | all(.typeCode == "CASH_OUT" and .status == "COMPLETED"))' \
  'Filtered agent history contains matching CASH_OUT items'

request GET "$BASE_URL/api/agent/transactions?status=FAILED" '' -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent history surfaces FAILED attempts'
assert_json '.total >= 1 and (.items | any(.failureReason == "INSUFFICIENT_FUNDS"))' \
  'FAILED cash-in/cash-out attempts remain visible'

request GET "$BASE_URL/api/transactions/$CASH_OUT_ID" '' -b "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent can view receipt of own cash-out via /api/transactions/:id'

printf '\n[5] Ledger trial balance invariant\n'
TB="$(node --env-file=.env --input-type=module -e "
  import { db, closePool } from './src/config/db.js';
  try {
    const [[row]] = await db.execute('SELECT SUM(balance) AS total FROM v_ledger_balances');
    process.stdout.write(String(row.total));
  } finally { await closePool(); }
")"
if [[ "$TB" == "0.00" ]]; then
  pass 'Trial balance across all ledger accounts is 0.00'
else
  fail "Expected trial balance 0.00, got $TB"
fi

printf '\n%s\n' '----------------------------------------'
printf 'Stage 5 agent & demo storyline results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
