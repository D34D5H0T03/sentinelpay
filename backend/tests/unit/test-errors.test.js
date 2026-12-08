import test from "node:test";
import assert from "node:assert/strict";

import {
  AppError,
  POST_TRANSFER_ERROR_CODES,
  REVERSE_TRANSACTION_ERROR_MAP,
} from "../../src/lib/errors.js";

test("AppError maps known catalogue codes to HTTP status and default message", () => {
  const notFound = new AppError("NOT_FOUND");
  assert.equal(notFound.name, "AppError");
  assert.equal(notFound.code, "NOT_FOUND");
  assert.equal(notFound.status, 404);
  assert.ok(notFound.message.length > 0);
  assert.equal(notFound.details, undefined);

  const insufficient = new AppError("INSUFFICIENT_FUNDS");
  assert.equal(insufficient.status, 422);
  assert.equal(insufficient.code, "INSUFFICIENT_FUNDS");

  const unknownType = new AppError("UNKNOWN_TRANSACTION_TYPE");
  assert.equal(unknownType.status, 400);
  assert.equal(unknownType.code, "UNKNOWN_TRANSACTION_TYPE");
});

test("POST_TRANSFER_ERROR_CODES maps every procedure failure code in CATALOG", () => {
  assert.equal(Object.isFrozen(POST_TRANSFER_ERROR_CODES), true);
  assert.equal(POST_TRANSFER_ERROR_CODES.size, 12);

  for (const code of POST_TRANSFER_ERROR_CODES) {
    const err = new AppError(code);
    assert.equal(err.code, code);
  }
  assert.equal(new AppError("SELF_TRANSFER_REQUIRES_SAME_HOLDER").status, 422);
});

test("REVERSE_TRANSACTION_ERROR_MAP maps every reversal error code in CATALOG", () => {
  assert.equal(Object.isFrozen(REVERSE_TRANSACTION_ERROR_MAP), true);
  assert.equal(Object.keys(REVERSE_TRANSACTION_ERROR_MAP).length, 5);

  for (const mappedCode of Object.values(REVERSE_TRANSACTION_ERROR_MAP)) {
    const err = new AppError(mappedCode);
    assert.equal(err.code, mappedCode);
  }

  assert.equal(new AppError("ALREADY_REVERSED").status, 409);
  assert.equal(new AppError("CASE_ALREADY_CLOSED").status, 409);
  assert.equal(new AppError("NOT_REVERSIBLE").status, 422);
  assert.equal(new AppError("REVERSAL_INSUFFICIENT_FUNDS").status, 422);
});

test("AppError supports custom message, details, and cause", () => {
  const rootCause = new Error("Underlying driver failure");
  const err = new AppError("VALIDATION_ERROR", {
    message: "Custom validation failure.",
    details: [{ field: "walletNo", message: "Invalid format." }],
    cause: rootCause,
  });

  assert.equal(err.status, 400);
  assert.equal(err.message, "Custom validation failure.");
  assert.deepEqual(err.details, [
    { field: "walletNo", message: "Invalid format." },
  ]);
  assert.equal(err.cause, rootCause);
});

test("AppError throws TypeError for unknown error codes", () => {
  assert.throws(() => new AppError("DOES_NOT_EXIST"), TypeError);
});
