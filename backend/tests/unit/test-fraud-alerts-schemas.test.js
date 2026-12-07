import test from "node:test";
import assert from "node:assert/strict";

import {
  alertIdParamsSchema,
  listAlertsQuerySchema,
  runFraudRulesSchema,
  updateAlertSchema,
} from "../../src/modules/fraud/fraud.schemas.js";

test("runFraudRulesSchema handles undefined body, valid asOf formats, and strict keys", () => {
  assert.deepEqual(runFraudRulesSchema.parse(undefined), {});
  assert.deepEqual(runFraudRulesSchema.parse({}), {});
  assert.deepEqual(
    runFraudRulesSchema.parse({ asOf: "2026-12-08 03:50:00" }),
    { asOf: "2026-12-08 03:50:00" },
  );
  assert.deepEqual(
    runFraudRulesSchema.parse({ asOf: "2026-12-07T21:50:00Z" }),
    { asOf: "2026-12-08 03:50:00" },
  );
  assert.equal(runFraudRulesSchema.safeParse({ asOf: "not-a-date" }).success, false);
  assert.equal(runFraudRulesSchema.safeParse({ extra: true }).success, false);
});

test("alertIdParamsSchema and listAlertsQuerySchema validate params, enums, and date order", () => {
  assert.deepEqual(alertIdParamsSchema.parse({ id: "9" }), { id: 9 });
  assert.equal(alertIdParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(alertIdParamsSchema.safeParse({ id: "abc" }).success, false);

  assert.deepEqual(
    listAlertsQuerySchema.parse({
      status: "OPEN",
      rule: "VELOCITY",
      severity: "MEDIUM",
      from: "2026-12-01",
      to: "2026-12-08",
      search: " 017 ",
      page: "1",
      pageSize: "20",
    }),
    {
      status: "OPEN",
      rule: "VELOCITY",
      severity: "MEDIUM",
      from: "2026-12-01",
      to: "2026-12-08",
      search: "017",
      page: 1,
      pageSize: 20,
    },
  );

  assert.equal(
    listAlertsQuerySchema.safeParse({ from: "2026-12-10", to: "2026-12-01" })
      .success,
    false,
  );
  assert.equal(listAlertsQuerySchema.safeParse({ rule: "UNKNOWN" }).success, false);
});

test("updateAlertSchema enforces DISMISSED reason requirement and blocks OPEN/IN_CASE targets", () => {
  assert.deepEqual(
    updateAlertSchema.parse({
      status: "DISMISSED",
      reason: "  Verified recurring salary payout  ",
    }),
    {
      status: "DISMISSED",
      reason: "Verified recurring salary payout",
    },
  );
  assert.deepEqual(updateAlertSchema.parse({ status: "CONFIRMED" }), {
    status: "CONFIRMED",
  });

  assert.equal(updateAlertSchema.safeParse({ status: "DISMISSED" }).success, false);
  assert.equal(
    updateAlertSchema.safeParse({ status: "DISMISSED", reason: "no" }).success,
    false,
  );
  assert.equal(updateAlertSchema.safeParse({ status: "IN_CASE" }).success, false);
  assert.equal(updateAlertSchema.safeParse({ status: "OPEN" }).success, false);
});
