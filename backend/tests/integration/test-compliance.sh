#!/usr/bin/env bash
# SentinelPay Stage 7A compliance read endpoints integration tests
# (audit logs, ledger accounts, trial balance, journal lookup, and reports).
# Run from any directory with: bash backend/tests/integration/test-compliance.sh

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
AUDITOR_COOKIE="$TMP_DIR/auditor.cookies"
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

printf '\nSentinelPay Stage 7A compliance tests\n'
printf 'API: %s\n\n' "$BASE_URL"

request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API first." >&2
  exit 2
fi
pass 'API health check succeeds'

printf '\n[1] Auth, role guards, and ephemeral AUDITOR user\n'
request GET "$BASE_URL/api/ledger/trial-balance"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/ledger/trial-balance is rejected'
request GET "$BASE_URL/api/audit-logs"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/audit-logs is rejected'
request GET "$BASE_URL/api/reports/daily-volume"
assert_status 401 "$HTTP_CODE" 'Unauthenticated GET /api/reports/daily-volume is rejected'

SUFFIX="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
AUDITOR_PHONE="018${SUFFIX}"
AUDITOR_PW='Stage7AuditorPass123!'
request POST "$BASE_URL/api/auth/register" "$(jq -n --arg p "$AUDITOR_PHONE" --arg pw "$AUDITOR_PW" '{fullName:"Stage Seven Auditor", phone:$p, dateOfBirth:"1995-01-01", address:"Dhaka", password:$pw}')"
assert_status 201 "$HTTP_CODE" "Register ephemeral user ($AUDITOR_PHONE) to assign AUDITOR role"
AUDITOR_ID="$(jq -r '.id' "$BODY_FILE")"

node --env-file=.env --input-type=module -e "
  import { db, closePool } from './src/config/db.js';
  try {
    const uid = Number(process.argv[1]);
    await db.execute('DELETE FROM user_roles WHERE user_id = ?', [uid]);
    await db.execute(\"INSERT INTO user_roles (user_id, role_id) SELECT ?, role_id FROM roles WHERE role_name = 'AUDITOR'\", [uid]);
  } finally { await closePool(); }
" "$AUDITOR_ID"
pass 'Assigned AUDITOR role exclusively to ephemeral auditor user'

login_user '01700000000' "$DEMO_PASSWORD" "$ADMIN_COOKIE" 'Admin'
login_user "$AUDITOR_PHONE" "$AUDITOR_PW" "$AUDITOR_COOKIE" 'Auditor'
login_user '01711111111' "$DEMO_PASSWORD" "$CUST_COOKIE" 'Customer 1'
login_user '01700000001' "$DEMO_PASSWORD" "$ANALYST_COOKIE" 'Fraud Analyst'

request GET "$BASE_URL/api/ledger/accounts" '' -b "$CUST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access ledger accounts'
request GET "$BASE_URL/api/audit-logs" '' -b "$ANALYST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Fraud analyst cannot access audit logs'
request GET "$BASE_URL/api/reports/fee-revenue" '' -b "$CUST_COOKIE"
assert_status 403 "$HTTP_CODE" 'Customer cannot access fee revenue report'

printf '\n[2] Ledger accounts, trial balance, and journal lookup\n'
request GET "$BASE_URL/api/ledger/accounts" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor reads ledger accounts'
assert_json 'type == "array" and length >= 4 and .[0].accountKind == "SYSTEM" and .[1].accountKind == "SYSTEM"' \
  'SYSTEM accounts (SETTLEMENT, FEE_REVENUE) appear first'

FEE_REV_BALANCE="$(jq -r '.[] | select(.systemCode == "FEE_REVENUE") | .balance' "$BODY_FILE")"

request GET "$BASE_URL/api/ledger/trial-balance" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor reads trial balance'
assert_json '.trialBalance == "0.00" and .isBalanced == true and (.accounts | length >= 4)' \
  'Trial balance is exactly 0.00 and isBalanced is true'

request GET "$BASE_URL/api/ledger/journals/1" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor looks up journal 1 by numeric ID'
assert_json '.journalId == 1 and .status == "POSTED" and .isBalanced == true and .totalDebit == .totalCredit and (.entries | length >= 2)' \
  'Journal 1 is POSTED and balanced with matching totals'
JOURNAL_1_REF="$(jq -r '.referenceNo' "$BODY_FILE")"

request GET "$BASE_URL/api/ledger/journals/$JOURNAL_1_REF" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin looks up journal by TX- reference number'
assert_json '.journalId == 1 and .referenceNo == $ref' 'Reference lookup matches journal 1' --arg ref "$JOURNAL_1_REF"

request GET "$BASE_URL/api/ledger/journals/99999999" '' -b "$AUDITOR_COOKIE"
assert_status 404 "$HTTP_CODE" 'Nonexistent journal returns 404'

request GET "$BASE_URL/api/ledger/journals/invalid-ref" '' -b "$AUDITOR_COOKIE"
assert_status 400 "$HTTP_CODE" 'Invalid journal identifier returns 400 VALIDATION_ERROR'

printf '\n[3] Audit logs endpoint (GET /api/audit-logs)\n'
# Ensure at least one FLOAT_LOAD audit row exists even if Stage 5 tests were not run on this DB
node --env-file=.env --input-type=module -e "
  import { db, closePool } from './src/config/db.js';
  import { recordAudit } from './src/modules/audit/audit.service.js';
  try {
    const [[row]] = await db.execute('SELECT COUNT(*) AS n FROM audit_logs');
    if (Number(row.n) === 0) {
      await recordAudit(null, {
        actorUserId: 1,
        action: 'COMPLIANCE_CHECK',
        entityType: 'SYSTEM',
        entityId: 0,
        newValues: { ok: true },
      });
    }
  } finally { await closePool(); }
"

request GET "$BASE_URL/api/audit-logs?page=1&pageSize=10" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor reads paginated audit logs'
assert_json '.page == 1 and .pageSize == 10 and (.total >= 1) and (.items | length >= 1)' 'Audit logs return pagination envelope with rows'

FIRST_ACTION="$(jq -r '.items[0].action' "$BODY_FILE")"
request GET "$BASE_URL/api/audit-logs?action=$FIRST_ACTION" '' -b "$ADMIN_COOKIE"
assert_status 200 "$HTTP_CODE" 'Admin filters audit logs by action'
assert_json '.total >= 1 and (.items | all(.action == $act))' 'Filtered audit logs match requested action' --arg act "$FIRST_ACTION"

printf '\n[4] Reports (daily-volume and fee-revenue)\n'
request GET "$BASE_URL/api/reports/daily-volume" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor fetches default 14-day daily volume report'
assert_json '(.days | length == 14) and (.summary.totalCount >= 1) and (.summary.totalVolume | type == "string")' \
  'Daily volume returns continuous 14-day series and string summary totals'

request GET "$BASE_URL/api/reports/daily-volume?from=2026-12-10&to=2026-12-01" '' -b "$ADMIN_COOKIE"
assert_status 400 "$HTTP_CODE" 'Inverted report date range returns 400'

request GET "$BASE_URL/api/reports/fee-revenue" '' -b "$AUDITOR_COOKIE"
assert_status 200 "$HTTP_CODE" 'Auditor fetches fee revenue report'
assert_json '.totalFeeRevenue == $feeBal and (.byType | length >= 1)' \
  'Total fee revenue matches FEE_REVENUE ledger account balance' --arg feeBal "$FEE_REV_BALANCE"

printf '\n%s\n' '----------------------------------------'
printf 'Stage 7A compliance test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

[[ "$FAIL_COUNT" -eq 0 ]]
