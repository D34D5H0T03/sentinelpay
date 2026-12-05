#!/usr/bin/env bash
# SentinelPay Stage 2 authentication smoke/integration tests.
# Run from any directory with: bash backend/tests/integration/test-authentication.sh

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
cd "$BACKEND_DIR" || exit 1

BASE_URL="${API_BASE_URL:-http://localhost:8080}"

if ! command -v curl >/dev/null 2>&1; then
  echo "ERROR: curl is required. Install it with: sudo apt install curl" >&2
  exit 2
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "ERROR: jq is required. Install it with: sudo apt install jq" >&2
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
HEADERS_FILE="$TMP_DIR/headers.txt"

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

# Usage: request METHOD URL [JSON_BODY] [additional curl options...]
# The response body and HTTP status are stored in BODY_FILE and HTTP_CODE.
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

printf '\nSentinelPay Stage 2 tests\n'
printf 'API: %s\n\n' "$BASE_URL"

# Make sure the API is running before touching the database seed or running tests.
request GET "$BASE_URL/api/health"
if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API health check failed (HTTP $HTTP_CODE). Start the API and try again." >&2
  [[ -s "$BODY_FILE" ]] && { jq . "$BODY_FILE" 2>/dev/null || cat "$BODY_FILE"; }
  exit 2
fi
pass 'API is reachable and the database health check succeeds'

# Refresh the five synthetic users' password hashes with the configured demo password.
printf '\n[1] Seed demo accounts\n'
if npm run seed:users >/dev/null; then
  pass 'Demo users have real bcrypt hashes'
else
  echo "ERROR: npm run seed:users failed. Check database access and DEMO_USER_PASSWORD." >&2
  exit 2
fi

# Generate an unused, valid Bangladeshi mobile number: 018 + 8 digits.
SUFFIX="$(printf '%05d%03d' "$(( $(date +%s) % 100000 ))" "$((RANDOM % 1000))")"
TEST_PHONE="018${SUFFIX}"
TEST_PASSWORD='Stage2TestPass123!'

REGISTER_PAYLOAD="$(jq -n \
  --arg fullName 'Stage Two Test Customer' \
  --arg phone "$TEST_PHONE" \
  --arg dateOfBirth '2002-01-15' \
  --arg address 'Dhaka, Bangladesh' \
  --arg password "$TEST_PASSWORD" \
  '{fullName:$fullName, phone:$phone, dateOfBirth:$dateOfBirth, address:$address, password:$password}')"

LOGIN_PAYLOAD="$(jq -n --arg phone "$TEST_PHONE" --arg password "$TEST_PASSWORD" '{phone:$phone,password:$password}')"
CUSTOMER_COOKIE="$TMP_DIR/customer.cookies"
ADMIN_COOKIE="$TMP_DIR/admin.cookies"

printf '\n[2] Registration and validation\n'
request POST "$BASE_URL/api/auth/register" "$REGISTER_PAYLOAD"
assert_status 201 "$HTTP_CODE" 'Register a new customer'
assert_json '.phone == $phone and (.id | type == "number")' 'Registration returns numeric id and the submitted phone' --arg phone "$TEST_PHONE"

if [[ "$HTTP_CODE" != "201" ]]; then
  echo "ERROR: Registration did not succeed; dependent tests cannot continue." >&2
  exit 1
fi

# The same payload must not create another user.
request POST "$BASE_URL/api/auth/register" "$REGISTER_PAYLOAD"
assert_status 409 "$HTTP_CODE" 'Duplicate phone registration is rejected'
assert_json '.error.code == "PHONE_ALREADY_REGISTERED"' 'Duplicate registration uses the documented error code'

BAD_PHONE_PAYLOAD="$(jq -n \
  --arg fullName 'Invalid Phone Test' \
  --arg dateOfBirth '2002-01-15' \
  --arg address 'Dhaka' \
  --arg password "$TEST_PASSWORD" \
  '{fullName:$fullName, phone:"01200000000", dateOfBirth:$dateOfBirth, address:$address, password:$password}')"
request POST "$BASE_URL/api/auth/register" "$BAD_PHONE_PAYLOAD"
assert_status 400 "$HTTP_CODE" 'Invalid phone number is rejected by Zod'
assert_json '.error.code == "VALIDATION_ERROR" and (.error.details | type == "array" and length > 0)' 'Validation response includes a details array'

EXTRA_FIELD_PAYLOAD="$(jq -n \
  --arg phone "018${SUFFIX:0:5}$(printf '%03d' "$(((RANDOM + 1) % 1000))")" \
  --arg password "$TEST_PASSWORD" \
  '{fullName:"Unexpected Role Test", phone:$phone, dateOfBirth:"2002-01-15", address:"Dhaka", password:$password, role:"ADMIN"}')"
request POST "$BASE_URL/api/auth/register" "$EXTRA_FIELD_PAYLOAD"
assert_status 400 "$HTTP_CODE" 'Unexpected role field is rejected'
assert_json '.error.code == "VALIDATION_ERROR"' 'Unexpected field uses VALIDATION_ERROR'

printf '\n[3] Customer login and authenticated identity\n'
request POST "$BASE_URL/api/auth/login" "$LOGIN_PAYLOAD" -c "$CUSTOMER_COOKIE" -D "$HEADERS_FILE"
assert_status 200 "$HTTP_CODE" 'Registered customer can log in'
assert_json '.roles | index("CUSTOMER") != null' 'Login response includes CUSTOMER role'

COOKIE_HEADER="$(grep -i '^set-cookie: sentinelpay_token=' "$HEADERS_FILE" 2>/dev/null | tr -d '\r' || true)"
if [[ "$COOKIE_HEADER" == *HttpOnly* && "$COOKIE_HEADER" == *SameSite=Lax* && "$COOKIE_HEADER" == *Path=/api* ]]; then
  pass 'Authentication cookie has HttpOnly, SameSite=Lax, and Path=/api'
else
  printf '  FAIL  Authentication cookie flags are incorrect or Set-Cookie is missing\n'
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

request GET "$BASE_URL/api/auth/me" '' -b "$CUSTOMER_COOKIE"
assert_status 200 "$HTTP_CODE" 'Authenticated customer can access /auth/me'
assert_json '.phone == $phone and .status == "ACTIVE" and .holder.type == "CUSTOMER"' '/auth/me returns the current customer and holder information' --arg phone "$TEST_PHONE"

request GET "$BASE_URL/api/auth/me"
assert_status 401 "$HTTP_CODE" 'Missing cookie is rejected'
assert_json '.error.code == "UNAUTHENTICATED"' 'Missing cookie returns UNAUTHENTICATED'

WRONG_PASSWORD_PAYLOAD="$(jq -n --arg phone "$TEST_PHONE" '{phone:$phone,password:"DefinitelyWrongPassword!"}')"
request POST "$BASE_URL/api/auth/login" "$WRONG_PASSWORD_PAYLOAD"
assert_status 401 "$HTTP_CODE" 'Incorrect password is rejected'
assert_json '.error.code == "UNAUTHENTICATED"' 'Incorrect password uses the generic authentication error'

UNKNOWN_USER_PAYLOAD="$(jq -n '{phone:"01800000000",password:"SomePassword123!"}')"
request POST "$BASE_URL/api/auth/login" "$UNKNOWN_USER_PAYLOAD"
assert_status 401 "$HTTP_CODE" 'Unknown phone number is rejected'
assert_json '.error.code == "UNAUTHENTICATED"' 'Unknown phone uses the same generic authentication error'

printf '\n[4] Demo user login and database-backed roles\n'
DEMO_PHONES=(
  '01700000000'
  '01700000001'
  '01711111111'
  '01722222222'
  '01733333333'
)
DEMO_ROLES=(
  'ADMIN'
  'FRAUD_ANALYST'
  'CUSTOMER'
  'CUSTOMER'
  'AGENT'
)

for index in "${!DEMO_PHONES[@]}"; do
  phone="${DEMO_PHONES[$index]}"
  role="${DEMO_ROLES[$index]}"
  cookie_file="$TMP_DIR/demo-${role}-${index}.cookies"
  payload="$(jq -n --arg phone "$phone" --arg password "$DEMO_PASSWORD" '{phone:$phone,password:$password}')"

  request POST "$BASE_URL/api/auth/login" "$payload" -c "$cookie_file"
  assert_status 200 "$HTTP_CODE" "Demo account $phone can log in"
  assert_json '.roles | index($role) != null' "Demo account $phone receives role $role" --arg role "$role"

  if [[ "$role" == 'ADMIN' ]]; then
    cp "$cookie_file" "$ADMIN_COOKIE"
  fi
done

printf '\n[5] Role authorization\n'
ROLE_TEST_URL="$BASE_URL/api/auth/_test/admin-only"

# This route is intentionally temporary. Add it to auth.routes.js for this test,
# then remove it before committing the feature.
if [[ ! -s "$ADMIN_COOKIE" ]]; then
  echo "ERROR: Could not obtain an administrator cookie; skipping role checks." >&2
  FAIL_COUNT=$((FAIL_COUNT + 1))
else
  request GET "$ROLE_TEST_URL" '' -b "$CUSTOMER_COOKIE"
  if [[ "$HTTP_CODE" == '404' ]]; then
    echo '  SKIP  Temporary /_test/admin-only route is not present; add it to test requireRole.'
  else
    assert_status 403 "$HTTP_CODE" 'Customer is forbidden from the admin-only route'
    assert_json '.error.code == "FORBIDDEN"' 'Wrong role returns FORBIDDEN'

    request GET "$ROLE_TEST_URL" '' -b "$ADMIN_COOKIE"
    assert_status 200 "$HTTP_CODE" 'Administrator can access the admin-only route'
    assert_json '.message == "Admin access granted."' 'Admin-only route confirms authorized access'
  fi
fi

printf '\n[6] Logout\n'
request POST "$BASE_URL/api/auth/logout" '' -b "$CUSTOMER_COOKIE" -c "$CUSTOMER_COOKIE" -D "$HEADERS_FILE"
assert_status 200 "$HTTP_CODE" 'Logout endpoint responds successfully'

request GET "$BASE_URL/api/auth/me" '' -b "$CUSTOMER_COOKIE"
assert_status 401 "$HTTP_CODE" 'Cleared cookie can no longer access /auth/me'

printf '\n[7] Login rate limiting (runs last because it consumes the IP quota)\n'
RATE_LIMIT_HIT=0
RATE_LIMIT_PAYLOAD="$(jq -n --arg phone "$TEST_PHONE" '{phone:$phone,password:"WrongRateLimitPassword!"}')"
for attempt in $(seq 1 12); do
  request POST "$BASE_URL/api/auth/login" "$RATE_LIMIT_PAYLOAD"
  if [[ "$HTTP_CODE" == '429' ]]; then
    if jq -e '.error.code == "RATE_LIMITED"' "$BODY_FILE" >/dev/null 2>&1; then
      pass "Login rate limiter returns RATE_LIMITED (after request $attempt in this check)"
      RATE_LIMIT_HIT=1
    else
      fail 'HTTP 429 response uses RATE_LIMITED'
      RATE_LIMIT_HIT=1
    fi
    break
  fi
done

if [[ "$RATE_LIMIT_HIT" -eq 0 ]]; then
  fail 'Login rate limiter did not return HTTP 429 within 12 attempts'
fi

printf '\n%s\n' '----------------------------------------'
printf 'Stage 2 test results: %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"
printf 'Test customer phone: %s\n' "$TEST_PHONE"
printf 'Test customer password: %s\n' "$TEST_PASSWORD"
printf 'Demo user password: value configured as DEMO_USER_PASSWORD in backend/.env\n'
printf '%s\n' '----------------------------------------'

if [[ "$FAIL_COUNT" -gt 0 ]]; then
  exit 1
fi

exit 0
