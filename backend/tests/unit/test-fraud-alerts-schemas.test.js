import test from "node:test";
import assert from "node:assert/strict";

import {
  addCaseEventSchema,
  alertIdParamsSchema,
  caseIdParamsSchema,
  closeCaseSchema,
  createCaseSchema,
  listAlertsQuerySchema,
  listCasesQuerySchema,
  runFraudRulesSchema,
  updateAlertSchema,
  updateCaseSchema,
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

test("case schemas validate case IDs, queries, alert deduplication, updates, events, and closing", () => {
  assert.deepEqual(caseIdParamsSchema.parse({ id: "14" }), { id: 14 });
  assert.equal(caseIdParamsSchema.safeParse({ id: "0" }).success, false);

  assert.deepEqual(
    listCasesQuerySchema.parse({
      status: "OPEN",
      outcome: "",
      assignedAnalystId: "2",
      search: " CASE-2026 ",
      page: "1",
      pageSize: "20",
    }),
    {
      status: "OPEN",
      outcome: undefined,
      assignedAnalystId: 2,
      search: "CASE-2026",
      page: 1,
      pageSize: 20,
    },
  );

  assert.deepEqual(
    createCaseSchema.parse({
      alertIds: ["7", 10, 7],
      note: "  Clustered velocity burst  ",
    }),
    {
      alertIds: [7, 10],
      note: "Clustered velocity burst",
    },
  );
  assert.equal(createCaseSchema.safeParse({ alertIds: [] }).success, false);

  assert.deepEqual(
    updateCaseSchema.parse({ assignedAnalystId: "2", status: "INVESTIGATING" }),
    { assignedAnalystId: 2, status: "INVESTIGATING" },
  );
  assert.deepEqual(updateCaseSchema.parse({ assignedAnalystId: null }), {
    assignedAnalystId: null,
  });
  assert.equal(updateCaseSchema.safeParse({ status: "CLOSED" }).success, false);
  assert.equal(updateCaseSchema.safeParse({}).success, false);

  assert.deepEqual(
    addCaseEventSchema.parse({ body: "  Contacted agent outlet for confirmation.  " }),
    { body: "Contacted agent outlet for confirmation." },
  );
  assert.equal(addCaseEventSchema.safeParse({ body: "x" }).success, false);

  assert.deepEqual(
    closeCaseSchema.parse({
      outcome: "CONFIRMED_FRAUD",
      note: "  Confirmed ring activity  ",
    }),
    {
      outcome: "CONFIRMED_FRAUD",
      note: "Confirmed ring activity",
    },
  );
  assert.equal(closeCaseSchema.safeParse({ outcome: "DISMISSED" }).success, false);
});
