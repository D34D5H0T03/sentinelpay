import test from "node:test";
import assert from "node:assert/strict";

import { listAuditLogsQuerySchema } from "../../src/modules/audit/audit.schemas.js";
import { journalLookupParamsSchema } from "../../src/modules/ledger/ledger.schemas.js";
import { reportDateRangeQuerySchema } from "../../src/modules/reports/reports.schemas.js";

test("listAuditLogsQuerySchema validates filters, dates, and pagination", () => {
  assert.deepEqual(
    listAuditLogsQuerySchema.parse({
      action: "FLOAT_LOAD",
      entityType: "WALLET",
      actorUserId: "1",
      from: "2026-12-01",
      to: "2026-12-07",
      search: "AG-DHK",
      page: "1",
      pageSize: "20",
    }),
    {
      action: "FLOAT_LOAD",
      entityType: "WALLET",
      actorUserId: 1,
      from: "2026-12-01",
      to: "2026-12-07",
      search: "AG-DHK",
      page: 1,
      pageSize: 20,
    },
  );

  assert.equal(
    listAuditLogsQuerySchema.safeParse({
      from: "2026-12-10",
      to: "2026-12-01",
    }).success,
    false,
  );
  assert.equal(
    listAuditLogsQuerySchema.safeParse({ pageSize: "101" }).success,
    false,
  );
});

test("journalLookupParamsSchema accepts positive integer IDs and TX- references", () => {
  assert.deepEqual(journalLookupParamsSchema.parse({ id: "3" }), { id: "3" });
  assert.deepEqual(
    journalLookupParamsSchema.parse({ id: " TX-DEMO-003 " }),
    { id: "TX-DEMO-003" },
  );

  assert.equal(journalLookupParamsSchema.safeParse({ id: "0" }).success, false);
  assert.equal(
    journalLookupParamsSchema.safeParse({ id: "-1" }).success,
    false,
  );
  assert.equal(
    journalLookupParamsSchema.safeParse({ id: "bad-ref" }).success,
    false,
  );
});

test("reportDateRangeQuerySchema validates optional date ranges", () => {
  assert.deepEqual(reportDateRangeQuerySchema.parse({ from: "", to: "" }), {
    from: undefined,
    to: undefined,
  });
  assert.deepEqual(
    reportDateRangeQuerySchema.parse({
      from: "2026-12-01",
      to: "2026-12-07",
    }),
    { from: "2026-12-01", to: "2026-12-07" },
  );

  assert.equal(
    reportDateRangeQuerySchema.safeParse({
      from: "2026-12-08",
      to: "2026-12-07",
    }).success,
    false,
  );
  assert.equal(
    reportDateRangeQuerySchema.safeParse({
      from: "2026-02-30",
    }).success,
    false,
  );
});
