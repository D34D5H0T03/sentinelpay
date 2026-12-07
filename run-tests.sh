#!/usr/bin/env bash
# SentinelPay full test suite runner (project root).
# Runs all unit tests first, then runs every integration test against a freshly
# restarted backend server instance (without resetting the database).

set -uo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT_DIR/backend"
TEST_PORT="${TEST_PORT:-18080}"
BASE_URL="http://127.0.0.1:${TEST_PORT}"

TMP_DIR="$(mktemp -d)"
SERVER_LOG="$TMP_DIR/server.log"
SERVER_PID=""

stop_server() {
  if [[ -n "${SERVER_PID:-}" ]]; then
    if kill -0 "$SERVER_PID" 2>/dev/null; then
      kill "$SERVER_PID" 2>/dev/null || true
    fi
    wait "$SERVER_PID" 2>/dev/null || true
    SERVER_PID=""
  fi
}

cleanup() {
  stop_server
  rm -rf "$TMP_DIR"
}

trap cleanup EXIT INT TERM

for cmd in node curl jq; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: '$cmd' is required to run the test suite." >&2
    exit 2
  fi
done

if [[ ! -f "$BACKEND_DIR/.env" ]]; then
  echo "ERROR: $BACKEND_DIR/.env was not found." >&2
  exit 2
fi

cd "$BACKEND_DIR" || exit 1

start_server() {
  stop_server
  : >"$SERVER_LOG"

  PORT="$TEST_PORT" node --env-file=.env src/server.js >"$SERVER_LOG" 2>&1 &
  SERVER_PID=$!

  local attempt
  for attempt in $(seq 1 50); do
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
      echo "ERROR: Backend server exited prematurely during startup."
      cat "$SERVER_LOG"
      SERVER_PID=""
      return 1
    fi

    if curl -fsS "$BASE_URL/api/health" >/dev/null 2>&1; then
      return 0
    fi

    sleep 0.2
  done

  echo "ERROR: Backend server did not become healthy at $BASE_URL within 10s."
  cat "$SERVER_LOG"
  stop_server
  return 1
}

declare -a SUITE_NAMES=()
declare -a SUITE_STATUSES=()
declare -a SUITE_DURATIONS=()

TOTAL_SUITES=0
PASSED_SUITES=0
FAILED_SUITES=0

record_suite() {
  local name="$1"
  local status="$2"
  local duration="$3"
  SUITE_NAMES+=("$name")
  SUITE_STATUSES+=("$status")
  SUITE_DURATIONS+=("$duration")
  TOTAL_SUITES=$((TOTAL_SUITES + 1))
  if [[ "$status" == "PASS" ]]; then
    PASSED_SUITES=$((PASSED_SUITES + 1))
  else
    FAILED_SUITES=$((FAILED_SUITES + 1))
  fi
}

printf '============================================================\n'
printf 'SentinelPay Full Test Runner\n'
printf 'Project Root : %s\n' "$ROOT_DIR"
printf 'Test API URL : %s\n' "$BASE_URL"
printf '============================================================\n\n'

# ------------------------------------------------------------------
# Phase 1: Unit Tests
# ------------------------------------------------------------------
printf '>>> Phase 1: Unit Tests\n'
printf '%s\n' '------------------------------------------------------------'

unit_start=$SECONDS
if node --test tests/unit/*.test.js 2>&1; then
  unit_rc=0
else
  unit_rc=$?
fi
unit_elapsed=$((SECONDS - unit_start))

if (( unit_rc == 0 )); then
  record_suite "unit (tests/unit/*.test.js)" "PASS" "${unit_elapsed}s"
else
  record_suite "unit (tests/unit/*.test.js)" "FAIL" "${unit_elapsed}s"
fi

printf '\n'

# ------------------------------------------------------------------
# Phase 2: Integration Tests (fresh server restart per suite)
# ------------------------------------------------------------------
mapfile -t INTEGRATION_TESTS < <(
  find tests/integration -maxdepth 1 -type f \( -name 'test-*.sh' -o -name 'test-*.test.js' \) | sort
)

if (( ${#INTEGRATION_TESTS[@]} == 0 )); then
  echo "ERROR: No integration test files found in $BACKEND_DIR/tests/integration." >&2
  exit 2
fi

printf '>>> Phase 2: Integration Tests (%d suites, fresh server per suite)\n' "${#INTEGRATION_TESTS[@]}"
printf '%s\n' '------------------------------------------------------------'

suite_index=0
for test_path in "${INTEGRATION_TESTS[@]}"; do
  suite_index=$((suite_index + 1))
  suite_name="$(basename "$test_path")"

  printf '\n[%d/%d] Restarting server for %s\n' "$suite_index" "${#INTEGRATION_TESTS[@]}" "$suite_name"

  suite_start=$SECONDS
  if ! start_server; then
    suite_elapsed=$((SECONDS - suite_start))
    record_suite "integration/$suite_name" "FAIL (server start)" "${suite_elapsed}s"
    continue
  fi

  if [[ "$test_path" == *.sh ]]; then
    if API_BASE_URL="$BASE_URL" bash "$test_path" 2>&1; then
      test_rc=0
    else
      test_rc=$?
    fi
  else
    if API_BASE_URL="$BASE_URL" node --env-file=.env --test "$test_path" 2>&1; then
      test_rc=0
    else
      test_rc=$?
    fi
  fi

  stop_server
  suite_elapsed=$((SECONDS - suite_start))

  if (( test_rc == 0 )); then
    record_suite "integration/$suite_name" "PASS" "${suite_elapsed}s"
  else
    record_suite "integration/$suite_name" "FAIL (exit $test_rc)" "${suite_elapsed}s"
  fi
done

# ------------------------------------------------------------------
# Final Summary
# ------------------------------------------------------------------
printf '\n============================================================\n'
printf 'Final Test Summary\n'
printf '============================================================\n'
printf '%-45s %-18s %s\n' "Suite" "Result" "Duration"
printf '%s\n' '------------------------------------------------------------'

for i in "${!SUITE_NAMES[@]}"; do
  printf '%-45s %-18s %s\n' "${SUITE_NAMES[$i]}" "${SUITE_STATUSES[$i]}" "${SUITE_DURATIONS[$i]}"
done

printf '%s\n' '------------------------------------------------------------'
printf 'Total Suites : %d\n' "$TOTAL_SUITES"
printf 'Passed       : %d\n' "$PASSED_SUITES"
printf 'Failed       : %d\n' "$FAILED_SUITES"
printf '============================================================\n'

if (( FAILED_SUITES > 0 )); then
  exit 1
fi
