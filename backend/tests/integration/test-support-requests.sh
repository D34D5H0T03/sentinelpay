#!/usr/bin/env bash
# SentinelPay customer support requests integration tests.
# Covers: TRANSACTION_REVERSAL, FRAUD_CHECK, KYC_REVIEW, LIMIT_INCREASE, WALLET_UNFREEZE,
# duplicate-open conflict, cross-owner isolation, FRAUD_ANALYST scope, and cancel/resolve flows.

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
    fail "$label (expected HTTP $expected, got HTTP $actual)"
  fi
}

assert_json() {
  local expr="$1"
  local label="$2"
  shift 2 || true
  if jq -e "$@" "$expr" "$BODY_FILE" >/dev/null 2>&1; then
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
  local data="${3-}"
  if (( $# >= 3 )); then
    shift 3
  else
    shift "$#"
  fi

  local -a args=(
    -sS
    -o "$BODY_FILE"
    -w '%{http_code}'
    -X "$method"
    -H 'Accept: application/json'
    "$@"
  )

  if [[ -n "$data" ]]; then
    args+=(-H 'Content-Type: application/json' --data-raw "$data")
  fi

  HTTP_CODE="$(curl "${args[@]}" "$url")" || HTTP_CODE="000"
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
    echo "ERROR: Login rate limiter triggered (429)." >&2
    exit 2
  fi
  assert_status 200 "$HTTP_CODE" "Log in as $label ($phone)"
}

printf '\nSentinelPay customer support requests integration tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE)." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Provision ephemeral customers and fund Customer A\n'
SUFFIX="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
PHONE_A="019${SUFFIX}"
PHONE_B="014${SUFFIX}"
CUST_PW='SupportPass123!'

request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_A" --arg pw "$CUST_PW" '{fullName:"Support Alice", phone:$p, dateOfBirth:"1997-06-15", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer A ($PHONE_A)"
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$PHONE_B" --arg pw "$CUST_PW" '{fullName:"Support Bob", phone:$p, dateOfBirth:"1998-07-15", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register Customer B ($PHONE_B)"

login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Admin'
login_user '01700000001' "$DEMO_PASSWORD" "$ANALYST_COOKIE" 'Fraud Analyst'
login_user '01733333333' "$DEMO_PASSWORD" "$AGENT_COOKIE" 'Agent'
login_user "$PHONE_A" "$CUST_PW" "$CUST_A_COOKIE" 'Customer A'
login_user "$PHONE_B" "$CUST_PW" "$CUST_B_COOKIE" 'Customer B'

request GET "$BASE_URL/api/wallets" '' -b "$CUST_A_COOKIE"
WALLET_A_ID="$(jq -r '.[0].walletId' "$BODY_FILE")"

request POST "$BASE_URL/api/admin/float-load" "$(jq -n --arg ik "$(new_uuid)" '{agentWalletNo:"AG-DHK-001",amount:"5000.00",idempotencyKey:$ik}')" -b "$ADMIN_COOKIE"
assert_status 201 "$HTTP_CODE" 'Admin loads float'

request POST "$BASE_URL/api/agent/cash-in" "$(jq -n --arg p "$PHONE_A" --arg ik "$(new_uuid)" '{phone:$p,amount:"2000.00",idempotencyKey:$ik}')" -b "$AGENT_COOKIE"
assert_status 201 "$HTTP_CODE" 'Agent cashes in 2000.00 to Customer A'

request POST "$BASE_URL/api/transactions/send" "$(jq -n --arg to "$PHONE_B" --arg ik "$(new_uuid)" --argjson w "$WALLET_A_ID" '{fromWalletId:$w,toWalletNo:$to,amount:"250.00",note:"Mistaken send",idempotencyKey:$ik}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A sends 250.00 to Customer B'
TXN_ID="$(jq -r '.transactionId' "$BODY_FILE")"

printf '\n[2] KYC_REVIEW request -> cancel flow and admin approval\n'
request POST "$BASE_URL/api/support-requests" '{"requestType":"KYC_REVIEW","reason":"Please review my NID 1234567890 for verification"}' -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A creates KYC_REVIEW request'
assert_json '.requestType == "KYC_REVIEW" and .status == "OPEN"' 'KYC_REVIEW starts OPEN'
KYC_REQ_1="$(jq -r '.requestId' "$BODY_FILE")"

# Duplicate OPEN request is blocked (409)
request POST "$BASE_URL/api/support-requests" '{"requestType":"KYC_REVIEW","reason":"Duplicate KYC request attempt"}' -b "$CUST_A_COOKIE"
assert_status 409 "$HTTP_CODE" 'Duplicate OPEN KYC_REVIEW request rejected with 409'

# Cross-customer cancel rejected (404)
request PATCH "$BASE_URL/api/support-requests/$KYC_REQ_1/cancel" '' -b "$CUST_B_COOKIE"
assert_status 404 "$HTTP_CODE" 'Customer B cannot cancel Customer A request (404)'

# Customer A cancels then re-submits
request PATCH "$BASE_URL/api/support-requests/$KYC_REQ_1/cancel" '' -b "$CUST_A_COOKIE"
assert_status 200 "$HTTP_CODE" 'Customer A cancels OPEN request'
assert_json '.status == "CANCELLED"' 'Status updated to CANCELLED'

request POST "$BASE_URL/api/support-requests" '{"requestType":"KYC_REVIEW","reason":"Re-submitted NID details for verification"}' -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A submits fresh KYC_REVIEW after cancellation'
KYC_REQ_2="$(jq -r '.requestId' "$BODY_FILE")"

# Fraud Analyst blocked from non-FRAUD_CHECK resolution (403)
request PATCH "$BASE_URL/api/support-requests/$KYC_REQ_2/resolve" '{"decision":"APPROVED","resolutionNote":"Analyst should not resolve KYC"}' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot resolve KYC_REVIEW (403)'

# Admin approves KYC_REVIEW with executeAction=true -> holder KYC becomes VERIFIED
request PATCH "$BASE_URL/api/support-requests/$KYC_REQ_2/resolve" '{"decision":"APPROVED","resolutionNote":"NID verified cleanly","executeAction":true}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin approves KYC_REVIEW'
assert_json '.status == "APPROVED"' 'KYC_REVIEW request marked APPROVED'

request GET "$BASE_URL/api/auth/me" '' -b "$CUST_A_COOKIE"
assert_json '.holder.kycStatus == "VERIFIED"' 'Customer A holder KYC updated to VERIFIED'

printf '\n[3] LIMIT_INCREASE request & approval creating wallet_limits override\n'
# Amount <= ceiling fails validation (400)
request POST "$BASE_URL/api/support-requests" "$(jq -n --argjson w "$WALLET_A_ID" '{requestType:"LIMIT_INCREASE",walletId:$w,limitType:"DAILY",requestedAmount:"50000.00",reason:"Not higher than 50000 ceiling"}')" -b "$CUST_A_COOKIE"
assert_status 400 "$HTTP_CODE" 'Limit increase at/below current ceiling rejected (400)'

request POST "$BASE_URL/api/support-requests" "$(jq -n --argjson w "$WALLET_A_ID" '{requestType:"LIMIT_INCREASE",walletId:$w,limitType:"DAILY",requestedAmount:"90000.00",reason:"Business disbursements require higher daily limit"}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A creates LIMIT_INCREASE (90000.00 DAILY)'
LIMIT_REQ_ID="$(jq -r '.requestId' "$BODY_FILE")"

request PATCH "$BASE_URL/api/support-requests/$LIMIT_REQ_ID/resolve" '{"decision":"APPROVED","resolutionNote":"Approved daily limit override","executeAction":true}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin approves LIMIT_INCREASE'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.limits.daily.max == "90000.00" and .limits.daily.adminMax == "90000.00"' 'Wallet detail immediately reflects 90000.00 DAILY override'

printf '\n[4] FRAUD_CHECK request reviewed by FRAUD_ANALYST opening linked fraud case\n'
request POST "$BASE_URL/api/support-requests" "$(jq -n --argjson t "$TXN_ID" '{requestType:"FRAUD_CHECK",transactionId:$t,reason:"Unrecognized transfer reported by customer"}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A submits FRAUD_CHECK request'
FRAUD_REQ_ID="$(jq -r '.requestId' "$BODY_FILE")"

request GET "$BASE_URL/api/support-requests/queue?status=OPEN" '' -b "$ANALYST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fraud analyst lists support queue'
assert_json '(.items | all(.requestType == "FRAUD_CHECK")) and (.items | any(.requestId == $rid))' 'Fraud analyst queue filters strictly to FRAUD_CHECK' --argjson rid "$FRAUD_REQ_ID"

request PATCH "$BASE_URL/api/support-requests/$FRAUD_REQ_ID/resolve" '{"decision":"APPROVED","resolutionNote":"Escalated to fraud investigation case","executeAction":true}' -b "$ANALYST_COOKIE"
assert_status 200 "$HTTP_CODE" 'Fraud analyst approves FRAUD_CHECK and opens linked fraud case'
assert_json '.status == "APPROVED" and (.linkedCaseId != null) and (.linkedCaseNo != null)' 'Support request links created fraud case'

printf '\n[5] TRANSACTION_REVERSAL request & approval invoking sp_reverse_transaction\n'
request POST "$BASE_URL/api/support-requests" "$(jq -n --argjson t "$TXN_ID" '{requestType:"TRANSACTION_REVERSAL",transactionId:$t,reason:"Transferred to wrong contact, requesting reversal"}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A creates TRANSACTION_REVERSAL request'
REV_REQ_ID="$(jq -r '.requestId' "$BODY_FILE")"

request PATCH "$BASE_URL/api/support-requests/$REV_REQ_ID/resolve" '{"decision":"APPROVED","resolutionNote":"Recipient agreed; reversed mistaken transfer","executeAction":true}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin approves TRANSACTION_REVERSAL with auto-reversal'
assert_json '.status == "APPROVED" and (.linkedReversalTxnId != null) and (.linkedReversalRef != null)' 'Support request links reversal transaction'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.balance == "2000.00"' 'Customer A recovered 250.00 + 5.00 fee (balance restored to 2000.00)'

printf '\n[6] WALLET_UNFREEZE request & approval restoring frozen wallet\n'
request PATCH "$BASE_URL/api/admin/wallets/$WALLET_A_ID/status" '{"status":"FROZEN"}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin freezes Wallet A for unfreeze test'

request POST "$BASE_URL/api/support-requests" "$(jq -n --argjson w "$WALLET_A_ID" '{requestType:"WALLET_UNFREEZE",walletId:$w,reason:"Security check completed, requesting wallet reactivation"}')" -b "$CUST_A_COOKIE"
assert_status 201 "$HTTP_CODE" 'Customer A creates WALLET_UNFREEZE request'
UNFREEZE_REQ_ID="$(jq -r '.requestId' "$BODY_FILE")"

request PATCH "$BASE_URL/api/support-requests/$UNFREEZE_REQ_ID/resolve" '{"decision":"APPROVED","resolutionNote":"Cleared for reactivation","executeAction":true}' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin approves WALLET_UNFREEZE'

request GET "$BASE_URL/api/wallets/$WALLET_A_ID" '' -b "$CUST_A_COOKIE"
assert_json '.status == "ACTIVE"' 'Wallet A status restored to ACTIVE'

printf '\n[7] Audit logs & ledger trial balance\n'
request GET "$BASE_URL/api/audit-logs?entityType=SUPPORT_REQUEST&pageSize=20" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin queries SUPPORT_REQUEST audit logs'
assert_json '(.items | any(.action == "CREATE_SUPPORT_REQUEST")) and (.items | any(.action == "RESOLVE_SUPPORT_REQUEST")) and (.items | any(.action == "CANCEL_SUPPORT_REQUEST"))' \
  'Audit logs capture create, cancel, and resolve actions'

request GET "$BASE_URL/api/ledger/trial-balance" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin checks trial balance'
assert_json '.isBalanced == true and .trialBalance == "0.00"' 'Ledger trial balance remains 0.00'

printf '\n%s\n' '----------------------------------------'
printf 'Support requests integration results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
