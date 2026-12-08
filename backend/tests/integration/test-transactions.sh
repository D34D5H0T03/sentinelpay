#!/usr/bin/env bash
# SentinelPay Stage 4 transaction integration tests.
# Run from any directory with: bash backend/tests/integration/test-transactions.sh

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
ANALYST_COOKIE="$TMP_DIR/analyst.cookies"
DEMO_CUST2_COOKIE="$TMP_DIR/demo_cust2.cookies"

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

printf '\nSentinelPay Stage 4 transaction integration tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision isolated test customers and fund Customer A\n'
SUFFIX_A="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
SUFFIX_B="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$(((RANDOM + 17) % 1000))")"
PHONE_A="018${SUFFIX_A}"
PHONE_B="019${SUFFIX_B}"
TEST_PW='Stage4TestPass123!'

REG_A="$(jq -n --arg p "$PHONE_A" --arg pw "$TEST_PW" '{fullName:"Stage Four Sender", phone:$p, dateOfBirth:"2000-05-10", address:"Dhaka", password:$pw}')"
REG_B="$(jq -n --arg p "$PHONE_B" --arg pw "$TEST_PW" '{fullName:"Stage Four Receiver", phone:$p, dateOfBirth:"2001-06-15", address:"Dhaka", password:$pw}')"

request POST "$BASE_URL/api/auth/register" "$REG_A"
assert_status 201 "$HTTP_CODE" "Register ephemeral Customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$REG_B"
assert_status 201 "$HTTP_CODE" "Register ephemeral Customer B ($PHONE_B)"

login_user "$PHONE_A" "$TEST_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$TEST_PW" "$CUST_B_COOKIE" 'Customer B'
login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Demo Admin'
login_user '01700000001' "$DEMO_PASSWORD" "$ANALYST_COOKIE" 'Demo Analyst'
login_user '01722222222' "$DEMO_PASSWORD" "$DEMO_CUST2_COOKIE" 'Demo Customer 2'

request GET "$BASE_URL/api/wallets" '' -b "$CUST_A_COOKIE"
WALLET_A_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
request GET "$BASE_URL/api/wallets" '' -b "$CUST_B_COOKIE"
WALLET_B_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

node --env-file=.env --input-type=module -e "
import { db, closePool } from './src/config/db.js';
import { postTransfer } from './src/modules/ledger/ledger.service.js';
try {
  const [[agent]] = await db.execute('SELECT user_id FROM app_users WHERE phone = ?', ['01733333333']);
  const res = await postTransfer({
    type: 'CASH_IN',
    userId: Number(agent.user_id),
    idempotencyKey: crypto.randomUUID(),
    sourceRef: 'AG-DHK-001',
    destRef: process.argv[1],
    amount: '500.00',
    note: 'Stage 4 test funding',
  });
  if (res.transaction.status !== 'COMPLETED') {
    throw new Error('Failed to fund Customer A: ' + JSON.stringify(res));
  }
} finally {
  await closePool();
}
" "$PHONE_A"
pass 'Funded Customer A wallet with 500.00 via CASH_IN from AG-DHK-001'

printf '\n[2] Fee quote endpoint (GET /api/transactions/quote)\n'
request GET "$BASE_URL/api/transactions/quote?type=SEND_MONEY&amount=1200.00"
assert_status 401 "$HTTP_CODE" 'Unauthenticated quote request is rejected'

request GET "$BASE_URL/api/transactions/quote?type=SEND_MONEY&amount=1200.00" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Quote SEND_MONEY 1200.00 succeeds'
assert_json '.fee == "5.00" and .total == "1205.00" and .amount == "1200.00"' 'SEND_MONEY quote returns 5.00 fee and 1205.00 total'

request GET "$BASE_URL/api/transactions/quote?type=CASH_OUT&amount=1000.00" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Quote CASH_OUT 1000.00 succeeds'
assert_json '.fee == "18.50" and .total == "1018.50"' 'CASH_OUT quote returns 1.85% fee (18.50)'

request GET "$BASE_URL/api/transactions/quote?type=CASH_IN&amount=5000.00" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Quote CASH_IN 5000.00 succeeds'
assert_json '.fee == "0.00" and .total == "5000.00"' 'CASH_IN quote returns 0.00 fee'

request GET "$BASE_URL/api/transactions/quote?type=SEND_MONEY&amount=0.00" '' -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Zero amount quote returns 400'
assert_json '.error.code == "INVALID_AMOUNT"' 'Zero amount returns INVALID_AMOUNT'

printf '\n[3] Validation, ownership, and business error codes\n'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"0.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Zero-amount send returns 400'
assert_json '.error.code == "INVALID_AMOUNT"' 'Zero-amount send uses INVALID_AMOUNT'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_A" --arg ik "$(new_uuid)" --argjson w "$WALLET_B_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"10.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 404 "$HTTP_CODE" 'Sending from another customer wallet returns 404'
assert_json '.error.code == "NOT_FOUND"' 'Cross-owner send returns NOT_FOUND'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_A" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"10.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Self-transfer returns 422'
assert_json '.error.code == "SOURCE_AND_DESTINATION_ARE_THE_SAME"' 'Self-transfer returns SOURCE_AND_DESTINATION_ARE_THE_SAME'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:"01900000000",amount:"10.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Unknown recipient returns 422'
assert_json '.error.code == "DESTINATION_NOT_FOUND"' 'Unknown recipient returns DESTINATION_NOT_FOUND'

FAILED_IK="$(new_uuid)"
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$FAILED_IK" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"600.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Over-balance send returns 422'
assert_json '.error.code == "INSUFFICIENT_FUNDS"' 'Over-balance send returns INSUFFICIENT_FUNDS'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$FAILED_IK" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"600.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Repeating a failed idempotencyKey returns original 422 error'
assert_json '.error.code == "INSUFFICIENT_FUNDS"' 'Repeated failed key replays INSUFFICIENT_FUNDS'

printf '\n[4] Wallet limit and status failure codes\n'
set_test_limit() {
  local limit_type="$1"
  local max_amt="$2"
  node --env-file=.env --input-type=module -e "
    import { db, closePool } from './src/config/db.js';
    try {
      await db.execute(
        'INSERT INTO wallet_limits (wallet_id, limit_type, effective_from, max_amount) VALUES (?, ?, CURDATE(), ?) ON DUPLICATE KEY UPDATE max_amount = VALUES(max_amount)',
        [Number(process.argv[2]), process.argv[3], process.argv[1]]
      );
    } finally { await closePool(); }
  " "$max_amt" "$WALLET_A_ID" "$limit_type"
}

clear_test_limit() {
  local limit_type="$1"
  node --env-file=.env --input-type=module -e "
    import { db, closePool } from './src/config/db.js';
    try {
      await db.execute(
        'DELETE FROM wallet_limits WHERE wallet_id = ? AND limit_type = ? AND effective_from = CURDATE()',
        [Number(process.argv[1]), process.argv[2]]
      );
    } finally { await closePool(); }
  " "$WALLET_A_ID" "$limit_type"
}

set_wallet_status() {
  local wid="$1"
  local st="$2"
  node --env-file=.env --input-type=module -e "
    import { db, closePool } from './src/config/db.js';
    try {
      await db.execute('UPDATE wallets SET status = ? WHERE wallet_id = ?', [process.argv[1], Number(process.argv[2])]);
    } finally { await closePool(); }
  " "$st" "$wid"
}

set_test_limit 'PER_TXN' '50.00'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"60.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Send above PER_TXN limit returns 422'
assert_json '.error.code == "PER_TRANSACTION_LIMIT_EXCEEDED"' 'Returns PER_TRANSACTION_LIMIT_EXCEEDED'
clear_test_limit 'PER_TXN'

set_test_limit 'DAILY' '120.00'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"100.00",note:"Limit seed",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Send 100.00 within DAILY limit succeeds (balance now 395.00)'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"30.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Send exceeding remaining DAILY limit returns 422'
assert_json '.error.code == "DAILY_LIMIT_EXCEEDED"' 'Returns DAILY_LIMIT_EXCEEDED'
clear_test_limit 'DAILY'

set_test_limit 'MONTHLY' '110.00'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"20.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Send exceeding remaining MONTHLY limit returns 422'
assert_json '.error.code == "MONTHLY_LIMIT_EXCEEDED"' 'Returns MONTHLY_LIMIT_EXCEEDED'
clear_test_limit 'MONTHLY'

set_wallet_status "$WALLET_B_ID" 'FROZEN'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"10.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Sending to frozen wallet returns 422'
assert_json '.error.code == "DESTINATION_WALLET_NOT_ACTIVE"' 'Returns DESTINATION_WALLET_NOT_ACTIVE'
set_wallet_status "$WALLET_B_ID" 'ACTIVE'

set_wallet_status "$WALLET_A_ID" 'FROZEN'
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"10.00",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 422 "$HTTP_CODE" 'Sending from frozen wallet returns 422'
assert_json '.error.code == "SOURCE_WALLET_NOT_ACTIVE"' 'Returns SOURCE_WALLET_NOT_ACTIVE'
set_wallet_status "$WALLET_A_ID" 'ACTIVE'

printf '\n[5] Completed transfer and idempotency replay\n'
SEND_IK="$(new_uuid)"
request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$SEND_IK" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"50.00",note:"Stage 4 happy path",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Send 50.00 completes with 201 Created'
assert_json '.status == "COMPLETED" and .amount == "50.00" and .fee == "5.00" and .type == "SEND_MONEY"' 'Completed receipt has expected amount, fee, and status'
TXN_ID="$(jq -r '.transactionId' "$BODY_FILE")"
TXN_REF="$(jq -r '.referenceNo' "$BODY_FILE")"

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$SEND_IK" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"50.00",note:"Stage 4 happy path",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Duplicate idempotencyKey returns 200 OK'
assert_json '.transactionId == $tid and .referenceNo == $ref and .status == "COMPLETED"' 'Duplicate replay returns original transactionId and referenceNo' --argjson tid "$TXN_ID" --arg ref "$TXN_REF"

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.balance == "340.00"' 'Sender balance is 340.00 (500 - 105 - 55, no double charge)'
request GET "$BASE_URL/api/wallets/$WALLET_B_ID" '' -b "$CUST_B_COOKIE"
assert_json '.balance == "150.00"' 'Recipient balance is 150.00 (100 + 50)'

printf '\n[6] Transaction history and receipt visibility\n'
request GET "$BASE_URL/api/transactions?status=FAILED" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer lists FAILED transaction attempts'
assert_json '.total >= 1 and (.items | any(.failureReason == "INSUFFICIENT_FUNDS"))' 'FAILED attempt remains visible with failureReason'

request GET "$BASE_URL/api/transactions?walletId=$WALLET_B_ID" '' -b "$CUST_A_COOKIE"
assert_status 404 "$HTTP_CODE" 'Filtering by another customer walletId returns 404'

request GET "$BASE_URL/api/transactions/$TXN_ID" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Sender views transaction receipt'
assert_json '.referenceNo == $ref and (.history | length >= 2)' 'Receipt includes status history' --arg ref "$TXN_REF"

request GET "$BASE_URL/api/transactions/$TXN_ID" '' -b "$CUST_B_COOKIE"
assert_status 200 "$HTTP_CODE" 'Recipient views transaction receipt'

request GET "$BASE_URL/api/transactions/$TXN_ID" '' -b "$DEMO_CUST2_COOKIE"
assert_status 404 "$HTTP_CODE" 'Unrelated third-party customer gets 404 on receipt'

request GET "$BASE_URL/api/transactions/$TXN_ID" '' -b "$ANALYST_COOKIE"
assert_status 404 "$HTTP_CODE" 'Fraud analyst without an alert on party wallets gets 404'

request GET "$BASE_URL/api/transactions/$TXN_ID" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin can view any transaction receipt'

printf '\n[7] Ledger trial balance invariant\n'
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
printf 'Stage 4 transaction integration results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
