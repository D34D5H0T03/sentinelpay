import test from "node:test";
import assert from "node:assert/strict";

// Ensure config/env.js can load even when unit tests run without --env-file=.env.
process.env.NODE_ENV ??= "test";
process.env.DB_HOST ??= "127.0.0.1";
process.env.DB_PORT ??= "3306";
process.env.DB_USER ??= "sentinel_app";
process.env.DB_PASSWORD ??= "test_password";
process.env.DB_NAME ??= "sentinelpay";
process.env.DB_TIMEZONE ??= "+06:00";
process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-bytes-long";

const { POST_TRANSFER_ERROR_CODES, REVERSE_TRANSACTION_ERROR_MAP } =
  await import("../../src/lib/errors.js");
const { interpretPostTransferOutcome, interpretReverseOutcome } = await import(
  "../../src/modules/ledger/ledger.service.js"
);

test("interpretPostTransferOutcome maps COMPLETED/OK to 201", () => {
  assert.deepEqual(
    interpretPostTransferOutcome({
      txnId: 41,
      result: "COMPLETED",
      message: "OK",
    }),
    { isDuplicate: false, httpStatus: 201, txnId: 41 },
  );
});

test("interpretPostTransferOutcome maps DUPLICATE_REQUEST to 200", () => {
  assert.deepEqual(
    interpretPostTransferOutcome({
      txnId: 41,
      result: "COMPLETED",
      message: "DUPLICATE_REQUEST",
    }),
    {
      isDuplicate: true,
      httpStatus: 200,
      txnId: 41,
      result: "COMPLETED",
    },
  );
});

test("interpretPostTransferOutcome maps every known procedure code to AppError", () => {
  for (const code of POST_TRANSFER_ERROR_CODES) {
    assert.throws(
      () =>
        interpretPostTransferOutcome({
          txnId: 42,
          result: "FAILED",
          message: code,
        }),
      { name: "AppError", code },
    );
  }
});

test("interpretPostTransferOutcome hides unexpected SQL errors behind INTERNAL", () => {
  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    assert.throws(
      () =>
        interpretPostTransferOutcome({
          txnId: null,
          result: "FAILED",
          message: "Deadlock found when trying to get lock",
        }),
      { name: "AppError", code: "INTERNAL", status: 500 },
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test("interpretReverseOutcome maps COMPLETED/OK to 201 and reversal errors to AppError", () => {
  assert.deepEqual(
    interpretReverseOutcome({
      reversalTxnId: 57,
      result: "COMPLETED",
      message: "OK",
    }),
    { httpStatus: 201, reversalTxnId: 57 },
  );

  for (const [rawCode, expectedCode] of Object.entries(
    REVERSE_TRANSACTION_ERROR_MAP,
  )) {
    assert.throws(
      () =>
        interpretReverseOutcome({
          reversalTxnId: null,
          result: "FAILED",
          message: rawCode,
        }),
      { name: "AppError", code: expectedCode },
    );
  }

  const originalConsoleError = console.error;
  console.error = () => {};

  try {
    assert.throws(
      () =>
        interpretReverseOutcome({
          reversalTxnId: null,
          result: "FAILED",
          message: "Unexpected SQL exception",
        }),
      { name: "AppError", code: "INTERNAL", status: 500 },
    );
  } finally {
    console.error = originalConsoleError;
  }
});
