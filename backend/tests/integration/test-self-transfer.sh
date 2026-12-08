#!/usr/bin/env bash
# SentinelPay Phase 1 fee-free self-transfer integration tests.
# Run from any directory with: bash backend/tests/integration/test-self-transfer.sh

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

CUST_COOKIE="$TMP_DIR/cust.cookies"
CUST2_COOKIE="$TMP_DIR/cust2.cookies"
AGENT_COOKIE="$TMP_DIR/agent.cookies"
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

new_uuid() {
  node -e 'process.stdout.write(crypto.randomUUID())'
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

printf '\nSentinelPay self-transfer integration tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE)." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Seeded logins and customer dual-wallet setup\n'
request POST "$BASE_URL/api/auth/login" "$(jq -n --arg p '01700000000' --arg pw "$DEMO_PASSWORD" '{phone:$p,password:$pw}')" -c "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin login succeeds'

request POST "$BASE_URL/api/auth/login" "$(jq -n --arg p '01733333333' --arg pw "$DEMO_PASSWORD" '{phone:$p,password:$pw}')" -c "$AGENT_COOKIE"
assert_status 200 "$HTTP_CODE" 'Agent login succeeds'

request POST "$BASE_URL/api/auth/login" "$(jq -n --arg p '01722222222' --arg pw "$DEMO_PASSWORD" '{phone:$p,password:$pw}')" -c "$CUST2_COOKIE"
assert_status 200 "$HTTP_CODE" 'Demo Customer 2 login succeeds'

request GET "$BASE_URL/api/wallets" "" -b "$CUST2_COOKIE"
assert_status 200 "$HTTP_CODE" 'List Demo Customer 2 wallets'
FOREIGN_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

RAND_SUFFIX="$(printf '%08d' $(( (RANDOM * 32768 + RANDOM) % 100000000 )))"
CUST_PHONE="018${RAND_SUFFIX}"
CUST_PW="SelfPass123!"

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg fn 'Self Transfer Tester' --arg ph "$CUST_PHONE" --arg dob '1999-05-10' --arg addr 'Dhaka' --arg pw "$CUST_PW" '{fullName:$fn,phone:$ph,dateOfBirth:$dob,address:$addr,password:$pw}')"
assert_status 201 "$HTTP_CODE" 'Register fresh test customer'

request POST "$BASE_URL/api/auth/login" "$(jq -n --arg p "$CUST_PHONE" --arg pw "$CUST_PW" '{phone:$p,password:$pw}')" -c "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fresh customer login succeeds'

request POST "$BASE_URL/api/wallets" '{"label":"Savings"}' -b "$CUST_COOKIE"
assert_status 201 "$HTTP_CODE" 'Open second personal wallet'
SAVINGS_WALLET_ID="$(jq -r '.walletId' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets" "" -b "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'List customer wallets'
MAIN_WALLET_ID="$(jq -r --arg ph "$CUST_PHONE" '.[] | select(.walletNo == $ph) | .walletId' "$BODY_FILE")"

request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg ph "$CUST_PHONE" --arg ik "$(new_uuid)" '{phone:$ph,amount:"2000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 201 "$HTTP_CODE" 'Agent cashes in 2000.00 to fresh customer'

printf '\n[2] Fee quote and fee-free self-transfer execution\n'
request GET "$BASE_URL/api/transactions/quote?type=SELF_TRANSFER&amount=750.00" "" -b "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Quote SELF_TRANSFER returns 200'
assert_json '.fee == "0.00" and .total == "750.00"' 'Quote reports 0.00 fee'

SELF_IK="$(new_uuid)"
request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$MAIN_WALLET_ID" --argjson to "$SAVINGS_WALLET_ID" --arg ik "$SELF_IK" '{fromWalletId:$from,toWalletId:$to,amount:"750.00",note:"Save for rent",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 201 "$HTTP_CODE" 'Self-transfer creates COMPLETED transaction'
assert_json '.type == "SELF_TRANSFER" and .status == "COMPLETED" and .fee == "0.00" and .amount == "750.00"' 'Response reflects SELF_TRANSFER and 0.00 fee'
SELF_TXN_ID="$(jq -r '.transactionId' "$BODY_FILE")"
SELF_TXN_REF="$(jq -r '.referenceNo' "$BODY_FILE")"

request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$MAIN_WALLET_ID" --argjson to "$SAVINGS_WALLET_ID" --arg ik "$SELF_IK" '{fromWalletId:$from,toWalletId:$to,amount:"750.00",note:"Save for rent",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Duplicate idempotencyKey replays HTTP 200'
assert_json '.referenceNo == $ref' 'Replay returns original referenceNo' --arg ref "$SELF_TXN_REF"

request GET "$BASE_URL/api/wallets" "" -b "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fetch updated balances'
assert_json '([.[] | select(.walletId == $m) | .balance][0] == "1250.00") and ([.[] | select(.walletId == $s) | .balance][0] == "750.00")' 'Balances updated exactly without fee deduction' --argjson m "$MAIN_WALLET_ID" --argjson s "$SAVINGS_WALLET_ID"

request GET "$BASE_URL/api/wallets/$MAIN_WALLET_ID" "" -b "$CUST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fetch Main wallet limit usage'
assert_json '.limits.daily.used == "0.00" and .limits.monthly.used == "0.00"' 'Self-transfer does not consume external daily/monthly limits'

printf '\n[3] Validation, ownership, role, and balance guards\n'
request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$MAIN_WALLET_ID" --arg ik "$(new_uuid)" '{fromWalletId:$from,toWalletId:$from,amount:"100.00",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 400 "$HTTP_CODE" 'Same-wallet self-transfer rejected by schema'
assert_json '.error.code == "VALIDATION_ERROR"' 'Same-wallet returns VALIDATION_ERROR'

request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$MAIN_WALLET_ID" --argjson to "$FOREIGN_WALLET_ID" --arg ik "$(new_uuid)" '{fromWalletId:$from,toWalletId:$to,amount:"100.00",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 404 "$HTTP_CODE" 'Foreign destination wallet hidden with 404'
assert_json '.error.code == "NOT_FOUND"' 'Foreign wallet returns NOT_FOUND'

request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$MAIN_WALLET_ID" --argjson to "$SAVINGS_WALLET_ID" --arg ik "$(new_uuid)" '{fromWalletId:$from,toWalletId:$to,amount:"100.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 403 "$HTTP_CODE" 'Agent cannot invoke customer self-transfer endpoint'

request POST "$BASE_URL/api/transactions/self-transfer" "$(jq -n --argjson from "$SAVINGS_WALLET_ID" --argjson to "$MAIN_WALLET_ID" --arg ik "$(new_uuid)" '{fromWalletId:$from,toWalletId:$to,amount:"1500.00",idempotencyKey:$ik}')" -b "$CUST_COOKIE"
assert_status 422 "$HTTP_CODE" 'Insufficient balance returns 422'
assert_json '.error.code == "INSUFFICIENT_FUNDS"' 'Returns INSUFFICIENT_FUNDS'

request POST "$BASE_URL/api/admin/fee-rules" '{"typeCode":"SELF_TRANSFER","minAmount":"1.00","maxAmount":"1000.00","feeFlat":"5.00","feePercent":"0.00000","effectiveFrom":"2026-07-01"}' -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Admin cannot create fee rule on SELF_TRANSFER'

printf '\n[4] Reversal and ledger trial balance invariant\n'
request POST "$BASE_URL/api/admin/transactions/$SELF_TXN_ID/reverse" '{"reason":"Test reversal of self transfer"}' -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin reverses completed SELF_TRANSFER'
assert_json '.feeRefunded == "0.00"' 'Reversal reports 0.00 fee refunded'

request GET "$BASE_URL/api/ledger/trial-balance" "" -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin fetches trial balance'
assert_json '.isBalanced == true and .trialBalance == "0.00"' 'Ledger trial balance remains 0.00'

printf '\n%s\n' '----------------------------------------'
printf 'Self-transfer integration results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
