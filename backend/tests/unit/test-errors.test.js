import test from "node:test";
import assert from "node:assert/strict";

import { AppError } from "../../src/lib/errors.js";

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
