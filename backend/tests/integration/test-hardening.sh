#!/usr/bin/env bash
# SentinelPay Stage 10A security hardening & static SPA serving integration tests.
# Run from any directory with: bash backend/tests/integration/test-hardening.sh

set -uo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
ROOT_DIR="$(cd -- "$BACKEND_DIR/.." && pwd)"
cd "$BACKEND_DIR" || exit 1

BASE_URL="${API_BASE_URL:-http://127.0.0.1:8080}"

for cmd in curl jq node; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: $cmd is required." >&2
    exit 2
  fi
done

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
BODY_FILE="$TMP_DIR/body"
HEADERS_FILE="$TMP_DIR/headers"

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
    head -c 500 "$BODY_FILE"
    printf '\n'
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
    FAIL_COUNT=$((FAIL_COUNT + 1))
  fi
}

printf '=== SentinelPay Stage 10A Hardening & Static Serving Tests ===\n'
printf 'Target: %s\n\n' "$BASE_URL"

HTTP_CODE="$(curl --silent --show-error --dump-header "$HEADERS_FILE" --output "$BODY_FILE" --write-out '%{http_code}' "$BASE_URL/api/health" || true)"
assert_status "200" "$HTTP_CODE" "Health endpoint reachable"
if [[ "$HTTP_CODE" != "200" ]]; then
  exit 1
fi

printf '\n1. Verifying helmet security headers\n'
if grep -qi '^x-powered-by:' "$HEADERS_FILE"; then
  fail "X-Powered-By header should be suppressed"
else
  pass "X-Powered-By header is suppressed"
fi

for h in 'x-content-type-options: nosniff' 'x-frame-options:' 'content-security-policy:'; do
  if grep -qi "^${h}" "$HEADERS_FILE"; then
    pass "Header present: ${h%%:*}"
  else
    fail "Missing security header: ${h%%:*}"
  fi
done

printf '\n2. Verifying request body size limit (100kb)\n'
OVERSIZED_FILE="$TMP_DIR/large.json"
node -e 'process.stdout.write(JSON.stringify({ phone: "01711111111", password: "a".repeat(120 * 1024) }))' >"$OVERSIZED_FILE"
HTTP_CODE="$(curl --silent --show-error --output "$BODY_FILE" --write-out '%{http_code}' \
  -X POST -H 'Content-Type: application/json' --data-binary "@$OVERSIZED_FILE" "$BASE_URL/api/auth/login" || true)"
assert_status "400" "$HTTP_CODE" "JSON body > 100kb rejected with 400"
if jq -e '.error.code == "VALIDATION_ERROR"' "$BODY_FILE" >/dev/null 2>&1; then
  pass "Oversized body returns VALIDATION_ERROR"
else
  fail "Oversized body did not return VALIDATION_ERROR"
fi

printf '\n3. Verifying /api 404 isolation and frontend/dist SPA serving\n'
HTTP_CODE="$(curl --silent --show-error --output "$BODY_FILE" --write-out '%{http_code}' "$BASE_URL/api/nonexistent-endpoint" || true)"
assert_status "404" "$HTTP_CODE" "Unknown /api route returns 404"
if jq -e '.error.code == "NOT_FOUND"' "$BODY_FILE" >/dev/null 2>&1; then
  pass "Unknown /api route returns JSON NOT_FOUND"
else
  fail "Unknown /api route did not return JSON NOT_FOUND"
fi

HTTP_CODE="$(curl --silent --show-error --output "$BODY_FILE" --write-out '%{http_code}' -X POST "$BASE_URL/dashboard" || true)"
assert_status "404" "$HTTP_CODE" "Non-GET request outside /api returns 404 JSON"

if [[ -f "$ROOT_DIR/frontend/dist/index.html" ]]; then
  HTTP_CODE="$(curl --silent --show-error --dump-header "$HEADERS_FILE" --output "$BODY_FILE" --write-out '%{http_code}' "$BASE_URL/" || true)"
  assert_status "200" "$HTTP_CODE" "GET / serves frontend/dist/index.html"
  if grep -qi 'text/html' "$HEADERS_FILE" && grep -q '<div id="root"></div>' "$BODY_FILE"; then
    pass "Root response is built React HTML"
  else
    fail "Root response did not serve React HTML"
  fi

  HTTP_CODE="$(curl --silent --show-error --dump-header "$HEADERS_FILE" --output "$BODY_FILE" --write-out '%{http_code}' "$BASE_URL/admin/transactions" || true)"
  assert_status "200" "$HTTP_CODE" "Deep SPA route /admin/transactions falls back to index.html"
else
  printf '  INFO  frontend/dist/index.html absent; skipped SPA serving assertions\n'
fi

printf '\n'
printf '%s\n' '----------------------------------------'
printf 'Passed: %d\n' "$PASS_COUNT"
printf 'Failed: %d\n' "$FAIL_COUNT"
printf '%s\n' '----------------------------------------'

if (( FAIL_COUNT > 0 )); then
  exit 1
fi
