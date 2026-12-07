import test from "node:test";
import assert from "node:assert/strict";

import {
  adminAgentIdParamsSchema,
  adminHolderIdParamsSchema,
  adminHoldersQuerySchema,
  adminTransactionsQuerySchema,
  adminTransactionIdParamsSchema,
  adminUserIdParamsSchema,
  adminUsersQuerySchema,
  createAgentSchema,
  createStaffUserSchema,
  replaceUserRolesSchema,
  reverseTransactionSchema,
  updateAgentSchema,
  updateHolderKycSchema,
  updateUserStatusSchema,
} from "../../src/modules/admin/admin.schemas.js";

test("admin user, holder, and agent ID param schemas validate positive integers", () => {
  for (const schema of [
    adminUserIdParamsSchema,
    adminHolderIdParamsSchema,
    adminAgentIdParamsSchema,
  ]) {
    assert.deepEqual(schema.parse({ id: "12" }), { id: 12 });
    assert.equal(schema.safeParse({ id: "0" }).success, false);
    assert.equal(schema.safeParse({ id: "-3" }).success, false);
    assert.equal(schema.safeParse({ id: "abc" }).success, false);
    assert.equal(schema.safeParse({ id: "1", extra: true }).success, false);
  }
});

test("adminUsersQuerySchema normalizes optional filters and rejects invalid values", () => {
  assert.deepEqual(
    adminUsersQuerySchema.parse({
      role: "",
      status: "ACTIVE",
      search: " 017 ",
      page: "2",
      pageSize: "25",
    }),
    {
      role: undefined,
      status: "ACTIVE",
      search: "017",
      page: 2,
      pageSize: 25,
    },
  );

  assert.equal(adminUsersQuerySchema.safeParse({ role: "SUPERADMIN" }).success, false);
  assert.equal(adminUsersQuerySchema.safeParse({ status: "DELETED" }).success, false);
  assert.equal(adminUsersQuerySchema.safeParse({ pageSize: "101" }).success, false);
  assert.equal(adminUsersQuerySchema.safeParse({ extra: "1" }).success, false);
});

test("createStaffUserSchema allows only staff roles, deduplicates roles, and normalizes email", () => {
  assert.deepEqual(
    createStaffUserSchema.parse({
      phone: " 01911223344 ",
      email: "  Staff.User@SentinelPay.Local ",
      password: "Password123!",
      roles: ["AUDITOR", "FRAUD_ANALYST", "AUDITOR"],
    }),
    {
      phone: "01911223344",
      email: "staff.user@sentinelpay.local",
      password: "Password123!",
      roles: ["AUDITOR", "FRAUD_ANALYST"],
    },
  );

  assert.deepEqual(
    createStaffUserSchema.parse({
      phone: "01911223345",
      email: "   ",
      password: "Password123!",
      roles: ["ADMIN"],
    }),
    {
      phone: "01911223345",
      email: null,
      password: "Password123!",
      roles: ["ADMIN"],
    },
  );

  assert.equal(
    createStaffUserSchema.safeParse({
      phone: "01911223346",
      password: "Password123!",
      roles: ["CUSTOMER"],
    }).success,
    false,
  );
  assert.equal(
    createStaffUserSchema.safeParse({
      phone: "01911223346",
      password: "Password123!",
      roles: ["AGENT"],
    }).success,
    false,
  );
  assert.equal(
    createStaffUserSchema.safeParse({
      phone: "01911223346",
      password: "Password123!",
      roles: [],
    }).success,
    false,
  );
});

test("updateUserStatusSchema and replaceUserRolesSchema validate bounds and deduplicate", () => {
  assert.deepEqual(updateUserStatusSchema.parse({ status: "SUSPENDED" }), {
    status: "SUSPENDED",
  });
  assert.equal(updateUserStatusSchema.safeParse({ status: "BANNED" }).success, false);
  assert.equal(updateUserStatusSchema.safeParse({ status: "ACTIVE", extra: 1 }).success, false);

  assert.deepEqual(
    replaceUserRolesSchema.parse({
      roles: ["CUSTOMER", "ADMIN", "CUSTOMER"],
    }),
    {
      roles: ["CUSTOMER", "ADMIN"],
    },
  );
  assert.equal(replaceUserRolesSchema.safeParse({ roles: [] }).success, false);
  assert.equal(replaceUserRolesSchema.safeParse({ roles: ["GUEST"] }).success, false);
});

test("adminHoldersQuerySchema and updateHolderKycSchema validate filters and statuses", () => {
  assert.deepEqual(
    adminHoldersQuerySchema.parse({
      kycStatus: "UNVERIFIED",
      holderType: "CUSTOMER",
      search: " Rahim ",
      page: "1",
      pageSize: "50",
    }),
    {
      kycStatus: "UNVERIFIED",
      holderType: "CUSTOMER",
      search: "Rahim",
      page: 1,
      pageSize: 50,
    },
  );

  assert.equal(adminHoldersQuerySchema.safeParse({ holderType: "STAFF" }).success, false);
  assert.deepEqual(updateHolderKycSchema.parse({ kycStatus: "VERIFIED" }), {
    kycStatus: "VERIFIED",
  });
  assert.equal(updateHolderKycSchema.safeParse({ kycStatus: "PENDING" }).success, false);
});

test("createAgentSchema and updateAgentSchema validate fields, commissionRate, and non-empty updates", () => {
  assert.deepEqual(
    createAgentSchema.parse({
      fullName: " Karimgonj Agent ",
      phone: "01811223344",
      email: "",
      dateOfBirth: "1992-05-14",
      address: " 12 Station Road, Sylhet ",
      password: "Password123!",
      agentCode: " AG-SYL-099 ",
      outletName: " Karimgonj Cash Point ",
      district: " Sylhet ",
      commissionRate: "0.0075",
    }),
    {
      fullName: "Karimgonj Agent",
      phone: "01811223344",
      email: null,
      dateOfBirth: "1992-05-14",
      address: "12 Station Road, Sylhet",
      password: "Password123!",
      agentCode: "AG-SYL-099",
      outletName: "Karimgonj Cash Point",
      district: "Sylhet",
      commissionRate: "0.0075",
    },
  );

  assert.equal(
    createAgentSchema.safeParse({
      fullName: "Bad Commission Agent",
      phone: "01811223345",
      dateOfBirth: "1992-05-14",
      address: "12 Station Road",
      password: "Password123!",
      agentCode: "AG-SYL-100",
      outletName: "Cash Point",
      district: "Sylhet",
      commissionRate: "1.2500",
    }).success,
    false,
  );
  assert.equal(
    createAgentSchema.safeParse({
      fullName: "Future DOB Agent",
      phone: "01811223346",
      dateOfBirth: "2999-01-01",
      address: "12 Station Road",
      password: "Password123!",
      agentCode: "AG-SYL-101",
      outletName: "Cash Point",
      district: "Sylhet",
      commissionRate: "0.0050",
    }).success,
    false,
  );

  assert.deepEqual(
    updateAgentSchema.parse({
      outletName: " Updated Outlet ",
      commissionRate: "0.0125",
    }),
    {
      outletName: "Updated Outlet",
      commissionRate: "0.0125",
    },
  );
  assert.equal(updateAgentSchema.safeParse({}).success, false);
  assert.equal(updateAgentSchema.safeParse({ commissionRate: 0.01 }).success, false);
});

test("adminTransactionsQuerySchema validates enum filters and date ordering", () => {
  assert.deepEqual(
    adminTransactionsQuerySchema.parse({
      type: "SEND_MONEY",
      status: "COMPLETED",
      from: "2026-01-01",
      to: "2026-01-31",
      search: " TXN ",
      page: "1",
      pageSize: "20",
    }),
    {
      type: "SEND_MONEY",
      status: "COMPLETED",
      from: "2026-01-01",
      to: "2026-01-31",
      search: "TXN",
      page: 1,
      pageSize: 20,
    },
  );

  assert.equal(
    adminTransactionsQuerySchema.safeParse({
      from: "2026-02-10",
      to: "2026-02-01",
    }).success,
    false,
  );
  assert.equal(
    adminTransactionsQuerySchema.safeParse({ type: "WIRE" }).success,
    false,
  );
});

test("adminTransactionIdParamsSchema and reverseTransactionSchema validate reversal inputs", () => {
  assert.deepEqual(adminTransactionIdParamsSchema.parse({ id: "42" }), {
    id: 42,
  });
  assert.equal(adminTransactionIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(
    adminTransactionIdParamsSchema.safeParse({ id: "bad" }).success,
    false,
  );

  assert.deepEqual(
    reverseTransactionSchema.parse({
      reason: "  Sent to the wrong number, confirmed by customer  ",
    }),
    { reason: "Sent to the wrong number, confirmed by customer" },
  );
  assert.equal(reverseTransactionSchema.safeParse({ reason: "bad" }).success, false);
  assert.equal(reverseTransactionSchema.safeParse({ reason: "    " }).success, false);
  assert.equal(
    reverseTransactionSchema.safeParse({ reason: "Valid reason", extra: true })
      .success,
    false,
  );
});
