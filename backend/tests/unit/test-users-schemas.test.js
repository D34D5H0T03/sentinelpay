import test from "node:test";
import assert from "node:assert/strict";

import {
  changePasswordSchema,
  updateMeSchema,
} from "../../src/modules/users/users.schemas.js";

test("updateMeSchema validates address/email updates and normalizes blank email to null", () => {
  assert.deepEqual(
    updateMeSchema.parse({
      address: "  Banani, Dhaka  ",
      email: "  User@Example.COM ",
    }),
    { address: "Banani, Dhaka", email: "user@example.com" },
  );

  assert.deepEqual(updateMeSchema.parse({ email: "" }), { email: null });
  assert.deepEqual(updateMeSchema.parse({ email: null }), { email: null });

  assert.equal(updateMeSchema.safeParse({}).success, false);
  assert.equal(updateMeSchema.safeParse({ email: "not-an-email" }).success, false);
  assert.equal(updateMeSchema.safeParse({ address: "A" }).success, false);
  assert.equal(
    updateMeSchema.safeParse({ address: "Dhaka", role: "ADMIN" }).success,
    false,
  );
});

test("changePasswordSchema validates current and new passwords", () => {
  assert.deepEqual(
    changePasswordSchema.parse({
      currentPassword: "OldPassword123!",
      newPassword: "NewPassword123!",
    }),
    {
      currentPassword: "OldPassword123!",
      newPassword: "NewPassword123!",
    },
  );

  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: "SamePassword123!",
      newPassword: "SamePassword123!",
    }).success,
    false,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: "OldPassword123!",
      newPassword: "short",
    }).success,
    false,
  );
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: "",
      newPassword: "NewPassword123!",
    }).success,
    false,
  );
});
