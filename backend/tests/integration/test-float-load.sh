#!/usr/bin/env bash
# SentinelPay Stage 5 admin float-load integration tests.
# Run from any directory with: bash backend/tests/integration/test-float-load.sh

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
CUST_COOKIE="$TMP_DIR/cust.cookies"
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

new_uuid() {
  node -e 'process.stdout.write(crypto.randomUUID())'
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

printf '\nSentinelPay Stage 5 admin float-load tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Authentication and role guards\n'
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"1000.00",idempotencyKey:$ik}')"
assert_status 401 "$HTTP_CODE" 'Unauthenticated float-load is rejected'

login_demo '01700000000' "$ADMIN_COOKIE" 'Admin'
login_demo '01733333333' "$AGENT_COOKIE" 'Agent'
login_demo '01711111111' "$CUST_COOKIE" 'Customer 1'
login_demo '01700000001' "$ANALYST_COOKIE" 'Fraud Analyst'

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"1000.00",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot load float'

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"1000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 403 "$HTTP_CODE" 'Agent cannot load own float'

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"1000.00",idempotencyKey:$ik}')" -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot load float'

printf '\n[2] Validation and wallet-type checks\n'
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"0.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Zero amount float-load returns 400'
assert_json '.error.code == "INVALID_AMOUNT"' 'Zero amount returns INVALID_AMOUNT'

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"01711111111",amount:"1000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 422 "$HTTP_CODE" 'Float-load targeting a PERSONAL wallet is rejected'
assert_json '.error.code == "DESTINATION_NOT_FOUND"' 'PERSONAL wallet target returns DESTINATION_NOT_FOUND'

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-NOPE-999",amount:"1000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 422 "$HTTP_CODE" 'Unknown agentWalletNo returns 422'
assert_json '.error.code == "DESTINATION_NOT_FOUND"' 'Unknown target returns DESTINATION_NOT_FOUND'

printf '\n[3] Completed float load, idempotency, and audit log\n'
request GET "$BASE_URL/api/agent/dashboard" '' -b "$AGENT_COOKIE"
BEFORE_FLOAT="$(jq -r '.floatBalance' "$BODY_FILE")"
FLOAT_WALLET_ID="$(jq -r '.floatWallet.walletId' "$BODY_FILE")"

LOAD_IK="$(new_uuid)"
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$LOAD_IK" '{agentWalletNo:"AG-DHK-001",amount:"10000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin float-load completes with 201 Created'
assert_json '.type == "FLOAT_LOAD" and .status == "COMPLETED" and .amount == "10000.00" and .fee == "0.00" and .sourceRef == "SETTLEMENT" and .destRef == "AG-DHK-001"' \
  'Float-load receipt reflects SETTLEMENT -> AG-DHK-001 with 0.00 fee'

TXN_ID="$(jq -r '.transactionId' "$BODY_FILE")"
TXN_REF="$(jq -r '.referenceNo' "$BODY_FILE")"

EXPECTED_AFTER="$(node --input-type=module -e "
  import { addMoney } from './src/lib/money.js';
  process.stdout.write(addMoney(process.argv[1], '10000.00'));
" "$BEFORE_FLOAT")"

request GET "$BASE_URL/api/agent/dashboard" '' -b "$AGENT_COOKIE"
assert_json '.floatBalance == $bal' "Agent float balance increased from $BEFORE_FLOAT to $EXPECTED_AFTER" --arg bal "$EXPECTED_AFTER"

# Replay with same idempotencyKey must return 200 and create no extra balance or audit row
request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$LOAD_IK" '{agentWalletNo:"AG-DHK-001",amount:"10000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Duplicate float-load idempotencyKey returns 200 OK'
assert_json '.transactionId == $tid and .referenceNo == $ref' 'Duplicate replay returns original transactionId and referenceNo' --argjson tid "$TXN_ID" --arg ref "$TXN_REF"

request GET "$BASE_URL/api/agent/dashboard" '' -b "$AGENT_COOKIE"
assert_json '.floatBalance == $bal' 'Agent float balance unchanged after idempotency replay' --arg bal "$EXPECTED_AFTER"

AUDIT_COUNT="$(node --env-file=.env --input-type=module -e "
  import { db, closePool } from './src/config/db.js';
  try {
    const [rows] = await db.execute(
      \"SELECT COUNT(*) AS n, JSON_UNQUOTE(JSON_EXTRACT(MAX(new_values), '$.referenceNo')) AS refNo FROM audit_logs WHERE action = 'FLOAT_LOAD' AND entity_type = 'WALLET' AND entity_id = ? AND JSON_EXTRACT(new_values, '$.transactionId') = ?\",
      [Number(process.argv[1]), Number(process.argv[2])]
    );
    console.log(rows[0].n + ':' + rows[0].refNo);
  } finally { await closePool(); }
" "$FLOAT_WALLET_ID" "$TXN_ID")"

if [[ "$AUDIT_COUNT" == "1:$TXN_REF" ]]; then
  pass 'Exactly 1 FLOAT_LOAD audit_logs entry recorded (not duplicated on replay)'
else
  fail "Expected 1:$TXN_REF in audit_logs, got $AUDIT_COUNT"
fi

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
printf 'Stage 5 float-load test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
