#!/usr/bin/env bash
# SentinelPay Stage 8B transaction reversal integration tests.
# Run from any directory with: bash backend/tests/integration/test-reversal.sh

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
AGENT_COOKIE="$TMP_DIR/agent.cookies"
ANALYST_COOKIE="$TMP_DIR/analyst.cookies"
AUDITOR_COOKIE="$TMP_DIR/auditor.cookies"
SENDER_COOKIE="$TMP_DIR/sender.cookies"
RECIPIENT_COOKIE="$TMP_DIR/recipient.cookies"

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

printf '=== SentinelPay Stage 8B Reversal Integration Tests ===\n'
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

SENDER_PHONE="0181${UNIQ}"
RECIPIENT_PHONE="0192${UNIQ}"
AUDITOR_PHONE="0163${UNIQ}"
EPH_PASS="ReversalPass123!"

printf '\n1. Provisioning isolated actors and logging in\n'
login_as "01700000000" "$DEMO_PASSWORD" "$ADMIN_COOKIE" "Demo Admin"
login_as "01733333333" "$DEMO_PASSWORD" "$AGENT_COOKIE" "Demo Agent"
login_as "01700000001" "$DEMO_PASSWORD" "$ANALYST_COOKIE" "Demo Fraud Analyst"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$SENDER_PHONE" --arg pw "$EPH_PASS" '{fullName:"Stage8 Sender",phone:$p,dateOfBirth:"1995-04-10",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered ephemeral Sender"

request POST "$BASE_URL/api/auth/register" \
  "$(jq -nc --arg p "$RECIPIENT_PHONE" --arg pw "$EPH_PASS" '{fullName:"Stage8 Recipient",phone:$p,dateOfBirth:"1996-08-20",address:"Dhaka",password:$pw}')"
assert_status "201" "$HTTP_CODE" "Registered ephemeral Recipient"

STAFF_PAYLOAD="$(jq -nc --arg p "$AUDITOR_PHONE" --arg e "rev.auditor.${UNIQ}@sentinelpay.local" --arg pw "$EPH_PASS" \
  '{phone:$p,email:$e,password:$pw,roles:["AUDITOR"]}')"
request POST "$BASE_URL/api/admin/users" "$STAFF_PAYLOAD" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Created ephemeral Auditor"

login_as "$SENDER_PHONE" "$EPH_PASS" "$SENDER_COOKIE" "Ephemeral Sender"
login_as "$RECIPIENT_PHONE" "$EPH_PASS" "$RECIPIENT_COOKIE" "Ephemeral Recipient"
login_as "$AUDITOR_PHONE" "$EPH_PASS" "$AUDITOR_COOKIE" "Ephemeral Auditor"

request GET "$BASE_URL/api/auth/me" "" -b "$SENDER_COOKIE"
SENDER_HOLDER_ID="$(jq -r '.holder.id' "$BODY_FILE")"
request PATCH "$BASE_URL/api/admin/holders/$SENDER_HOLDER_ID/kyc" '{"kycStatus":"VERIFIED"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin verifies ephemeral Sender KYC (for 20000.00 transfer limit)"

request GET "$BASE_URL/api/wallets" "" -b "$SENDER_COOKIE"
SENDER_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
SENDER_WALLET_NO="$(jq -r '.[0].walletNo' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets" "" -b "$RECIPIENT_COOKIE"
RECIPIENT_WALLET_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"
RECIPIENT_WALLET_NO="$(jq -r '.[0].walletNo' "$BODY_FILE")"

printf '\n2. Checking RBAC guards, validation bounds, and missing transaction handling\n'
request POST "$BASE_URL/api/admin/transactions/1/reverse" '{"reason":"Unauthorized call check"}'
assert_status "401" "$HTTP_CODE" "Unauthenticated reversal returns 401"

request POST "$BASE_URL/api/admin/transactions/1/reverse" '{"reason":"Customer forbidden check"}' -b "$SENDER_COOKIE"
assert_status "403" "$HTTP_CODE" "Customer blocked from reversing (403)"

request POST "$BASE_URL/api/admin/transactions/1/reverse" '{"reason":"Auditor forbidden check"}' -b "$AUDITOR_COOKIE"
assert_status "403" "$HTTP_CODE" "Auditor blocked from reversing (403)"

request POST "$BASE_URL/api/admin/transactions/1/reverse" '{"reason":"Analyst forbidden check"}' -b "$ANALYST_COOKIE"
assert_status "403" "$HTTP_CODE" "Fraud analyst blocked from reversing (403)"

request POST "$BASE_URL/api/admin/transactions/abc/reverse" '{"reason":"Valid reversal reason"}' -b "$ADMIN_COOKIE"
assert_status "400" "$HTTP_CODE" "Non-numeric transaction ID rejected (400)"

request POST "$BASE_URL/api/admin/transactions/1/reverse" '{"reason":"bad"}' -b "$ADMIN_COOKIE"
assert_status "400" "$HTTP_CODE" "Reason shorter than 5 characters rejected (400)"

request POST "$BASE_URL/api/admin/transactions/99999999/reverse" '{"reason":"Missing transaction test"}' -b "$ADMIN_COOKIE"
assert_status "404" "$HTTP_CODE" "Unknown transaction ID returns 404"

printf '\n3. Funding agent/sender and reversing a fee-bearing SEND_MONEY transaction\n'
request POST "$BASE_URL/api/admin/float-load" \
  "$(jq -nc --arg k "$(uuid)" '{agentWalletNo:"AG-DHK-001",amount:"60000.00",idempotencyKey:$k}')" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Float loaded to AG-DHK-001"

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$SENDER_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"25000.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Agent cashed in 25000.00 to Sender"

# Record baseline metrics right before SEND_MONEY TXN_A
request GET "$BASE_URL/api/ledger/accounts" "" -b "$AUDITOR_COOKIE"
BASE_FEE_REV="$(jq -r '.[] | select(.systemCode == "FEE_REVENUE") | .balance' "$BODY_FILE")"

request GET "$BASE_URL/api/admin/dashboard" "" -b "$ADMIN_COOKIE"
BASE_TODAY_VOL="$(jq -r '.stats.todayVolume' "$BODY_FILE")"
BASE_TODAY_FEE="$(jq -r '.stats.todayFees' "$BODY_FILE")"

request GET "$BASE_URL/api/reports/fee-revenue" "" -b "$AUDITOR_COOKIE"
BASE_SEND_FEE_TOTAL="$(jq -r '(.byType[] | select(.typeCode == "SEND_MONEY") | .totalFeeRevenue) // "0.00"' "$BODY_FILE")"

request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$SENDER_WALLET_ID" --arg tw "$RECIPIENT_WALLET_NO" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"20000.00",note:"Invoice 8B",idempotencyKey:$k}')" -b "$SENDER_COOKIE"
assert_status "201" "$HTTP_CODE" "Sender sent 20000.00 (+5.00 fee) to Recipient"
TXN_A_ID="$(jq -r '.transactionId' "$BODY_FILE")"

INTERNAL_REASON="Fraud team confirmed misdirected transfer 8B"
request POST "$BASE_URL/api/admin/transactions/$TXN_A_ID/reverse" \
  "$(jq -nc --arg r "$INTERNAL_REASON" '{reason:$r}')" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Admin reversed TXN_A (201)"
assert_json '.reversalTransactionId > 0 and .originalTransactionId == $orig and .originalStatus == "REVERSED" and .amount == "20000.00" and .feeRefunded == "5.00"' \
  "Reversal response matches Stage 8 contract" --argjson orig "$TXN_A_ID"
REV_A_ID="$(jq -r '.reversalTransactionId' "$BODY_FILE")"
REV_A_REF="$(jq -r '.referenceNo' "$BODY_FILE")"

request GET "$BASE_URL/api/wallets/$SENDER_WALLET_ID" "" -b "$SENDER_COOKIE"
assert_json '.balance == "25000.00" and .limits.daily.used == "0.00"' \
  "Sender recovered full amount + fee (25000.00) and daily limit usage reset to 0.00"

request GET "$BASE_URL/api/wallets/$RECIPIENT_WALLET_ID" "" -b "$RECIPIENT_COOKIE"
assert_json '.balance == "0.00" and .limits.daily.used == "0.00" and .limits.monthly.used == "0.00"' \
  "Recipient balance returned to 0.00 and outgoing limits untouched by reversal"

request GET "$BASE_URL/api/ledger/accounts" "" -b "$AUDITOR_COOKIE"
assert_json '(.[] | select(.systemCode == "FEE_REVENUE") | .balance) == $b' \
  "FEE_REVENUE balance returned to pre-TXN_A baseline" --arg b "$BASE_FEE_REV"

request GET "$BASE_URL/api/ledger/journals/$REV_A_REF" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Reversal journal exists by TX reference"
assert_json '.status == "POSTED" and .isBalanced == true and (.entries | length == 3) and .totalDebit == "20005.00" and .totalCredit == "20005.00"' \
  "Reversal journal is POSTED, balanced, and swaps all 3 entries (20005.00)"

request GET "$BASE_URL/api/ledger/trial-balance" "" -b "$AUDITOR_COOKIE"
assert_json '.trialBalance == "0.00" and .isBalanced == true' "Trial balance stays 0.00 after reversal"

printf '\n4. Checking reason privacy, bidirectional links, and report/dashboard exclusion\n'
request GET "$BASE_URL/api/transactions/$REV_A_ID" "" -b "$SENDER_COOKIE"
assert_status "200" "$HTTP_CODE" "Customer reads reversal receipt"
assert_json '.note == "Reversed by SentinelPay" and .reversalOfTransactionId == $orig' \
  "Customer receipt masks internal reason and links back to TXN_A" --argjson orig "$TXN_A_ID"

request GET "$BASE_URL/api/transactions/$TXN_A_ID" "" -b "$SENDER_COOKIE"
assert_status "200" "$HTTP_CODE" "Customer reads reversed original receipt"
assert_json '.status == "REVERSED" and .reversedByTransactionId == $rev and .reversalTransaction.transactionId == $rev and (.history | map(.toStatus) | index("REVERSED") != null)' \
  "Original receipt shows REVERSED status, history timeline, and forward link" --argjson rev "$REV_A_ID"

request GET "$BASE_URL/api/wallets/$SENDER_WALLET_ID/statement?page=1&pageSize=10" "" -b "$SENDER_COOKIE"
assert_status "200" "$HTTP_CODE" "Customer statement loads"
assert_json 'any(.items[]; .transactionId == $rev and .txnType == "REVERSAL" and .side == "CREDIT" and .description == "Reversed by SentinelPay")' \
  "Customer statement masks reversal description" --argjson rev "$REV_A_ID"

request GET "$BASE_URL/api/transactions/$REV_A_ID" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Auditor reads reversal receipt"
assert_json '.note == $r' "Auditor sees internal reversal reason" --arg r "$INTERNAL_REASON"

request GET "$BASE_URL/api/admin/transactions?search=${REV_A_REF}" "" -b "$ADMIN_COOKIE"
assert_json '.items[0].note == $r and .items[0].reversalOfTransactionId == $orig' \
  "Admin transaction search sees internal reason and link" --arg r "$INTERNAL_REASON" --argjson orig "$TXN_A_ID"

request GET "$BASE_URL/api/admin/dashboard" "" -b "$ADMIN_COOKIE"
assert_json '.stats.todayVolume == $v and .stats.todayFees == $f' \
  "Dashboard todayVolume and todayFees exclude both REVERSED original and REVERSAL" \
  --arg v "$BASE_TODAY_VOL" --arg f "$BASE_TODAY_FEE"

request GET "$BASE_URL/api/reports/fee-revenue" "" -b "$AUDITOR_COOKIE"
assert_json '((.byType[] | select(.typeCode == "SEND_MONEY") | .totalFeeRevenue) // "0.00") == $f' \
  "Fee revenue report excludes both REVERSED original and REVERSAL" --arg f "$BASE_SEND_FEE_TOTAL"

printf '\n5. Checking state-machine failure guards (double reversal, reversal-of-reversal, FAILED txn)\n'
request POST "$BASE_URL/api/admin/transactions/$TXN_A_ID/reverse" '{"reason":"Duplicate reversal test"}' -b "$ADMIN_COOKIE"
assert_status "409" "$HTTP_CODE" "Reversing already-REVERSED transaction fails with 409 ALREADY_REVERSED"
assert_json '.error.code == "ALREADY_REVERSED"' "Error code is ALREADY_REVERSED"

request POST "$BASE_URL/api/admin/transactions/$REV_A_ID/reverse" '{"reason":"Reverse the reversal test"}' -b "$ADMIN_COOKIE"
assert_status "422" "$HTTP_CODE" "Reversing a REVERSAL fails with 422 NOT_REVERSIBLE"
assert_json '.error.code == "NOT_REVERSIBLE"' "Error code is NOT_REVERSIBLE"

request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$SENDER_WALLET_ID" --arg tw "$RECIPIENT_WALLET_NO" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"999999.00",note:"Guaranteed fail",idempotencyKey:$k}')" -b "$SENDER_COOKIE"
assert_status "422" "$HTTP_CODE" "Oversized transfer recorded as FAILED"

request GET "$BASE_URL/api/transactions?status=FAILED&page=1&pageSize=5" "" -b "$SENDER_COOKIE"
FAILED_TXN_ID="$(jq -r '.items[0].transactionId' "$BODY_FILE")"

request POST "$BASE_URL/api/admin/transactions/$FAILED_TXN_ID/reverse" '{"reason":"Cannot reverse failed transfer"}' -b "$ADMIN_COOKIE"
assert_status "422" "$HTTP_CODE" "Reversing FAILED transaction fails with 422 NOT_REVERSIBLE"
assert_json '.error.code == "NOT_REVERSIBLE"' "Error code is NOT_REVERSIBLE for FAILED txn"

printf '\n6. Checking REVERSAL_INSUFFICIENT_FUNDS, retry after top-up, FROZEN wallet reversal, and FLOAT_LOAD reversal\n'
request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$SENDER_WALLET_ID" --arg tw "$RECIPIENT_WALLET_NO" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"500.00",note:"Transfer B",idempotencyKey:$k}')" -b "$SENDER_COOKIE"
assert_status "201" "$HTTP_CODE" "Sender sent 500.00 (TXN_B) to Recipient"
TXN_B_ID="$(jq -r '.transactionId' "$BODY_FILE")"

request POST "$BASE_URL/api/transactions/send" \
  "$(jq -nc --argjson fw "$RECIPIENT_WALLET_ID" --arg tw "$SENDER_WALLET_NO" --arg k "$(uuid)" \
    '{fromWalletId:$fw,toWalletNo:$tw,amount:"300.00",note:"Recipient spends down",idempotencyKey:$k}')" -b "$RECIPIENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Recipient spent 300.00 (+5.00 fee), leaving 195.00"

request POST "$BASE_URL/api/admin/transactions/$TXN_B_ID/reverse" '{"reason":"Insufficient balance test"}' -b "$ADMIN_COOKIE"
assert_status "422" "$HTTP_CODE" "Reversing TXN_B fails when recipient balance < 500.00"
assert_json '.error.code == "REVERSAL_INSUFFICIENT_FUNDS"' "Error code is REVERSAL_INSUFFICIENT_FUNDS"

request POST "$BASE_URL/api/agent/cash-in" \
  "$(jq -nc --arg p "$RECIPIENT_PHONE" --arg k "$(uuid)" '{phone:$p,amount:"400.00",idempotencyKey:$k}')" -b "$AGENT_COOKIE"
assert_status "201" "$HTTP_CODE" "Recipient topped up with 400.00"

request PATCH "$BASE_URL/api/admin/wallets/$RECIPIENT_WALLET_ID/status" '{"status":"FROZEN"}' -b "$ADMIN_COOKIE"
assert_status "200" "$HTTP_CODE" "Admin froze Recipient wallet"

request POST "$BASE_URL/api/admin/transactions/$TXN_B_ID/reverse" '{"reason":"Retry reversal while frozen"}' -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Reversing TXN_B succeeds after top-up even with FROZEN recipient wallet"

request POST "$BASE_URL/api/admin/float-load" \
  "$(jq -nc --arg k "$(uuid)" '{agentWalletNo:"AG-DHK-001",amount:"1000.00",idempotencyKey:$k}')" -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Admin loaded 1000.00 float for FLOAT_LOAD reversal test"
FLOAT_TXN_ID="$(jq -r '.transactionId' "$BODY_FILE")"

request POST "$BASE_URL/api/admin/transactions/$FLOAT_TXN_ID/reverse" '{"reason":"Float load typo correction"}' -b "$ADMIN_COOKIE"
assert_status "201" "$HTTP_CODE" "Admin reversed FLOAT_LOAD transaction (201)"
assert_json '.feeRefunded == "0.00" and .originalStatus == "REVERSED"' "FLOAT_LOAD reversal succeeded with 0.00 fee"

printf '\n7. Checking audit trail and final trial balance\n'
request GET "$BASE_URL/api/audit-logs?action=TRANSACTION_REVERSED&entityType=TRANSACTION&entityId=${TXN_A_ID}" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Audit log query for TRANSACTION_REVERSED succeeds"
assert_json '(.items | length == 1) and (.items[0].action == "TRANSACTION_REVERSED")' \
  "Exactly one TRANSACTION_REVERSED row exists for TXN_A"

request GET "$BASE_URL/api/audit-logs?action=TRANSACTION_REVERSAL_REJECTED&entityType=TRANSACTION&entityId=${TXN_B_ID}" "" -b "$AUDITOR_COOKIE"
assert_status "200" "$HTTP_CODE" "Audit log query for TRANSACTION_REVERSAL_REJECTED succeeds"
assert_json '(.items | length == 1) and (.items[0].newValues.errorCode == "REVERSAL_INSUFFICIENT_FUNDS")' \
  "Rejected reversal attempt recorded TRANSACTION_REVERSAL_REJECTED"

request GET "$BASE_URL/api/ledger/trial-balance" "" -b "$AUDITOR_COOKIE"
assert_json '.trialBalance == "0.00" and .isBalanced == true' "Final ledger trial balance is 0.00"

printf '\n'
printf '%s\n' '----------------------------------------'
printf 'Passed: %d\n' "$PASS_COUNT"
printf 'Failed: %d\n' "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
