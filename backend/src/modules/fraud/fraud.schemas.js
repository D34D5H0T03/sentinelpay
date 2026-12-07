import { z } from "zod";

import {
  ALERT_STATUSES,
  CASE_OUTCOMES,
  CASE_STATUSES,
  RISK_RULES,
  RISK_SEVERITIES,
} from "../../lib/constants.js";
import {
  emptyToUndefined,
  optionalDateSchema,
  optionalPositiveIntSchema,
  positiveIdSchema,
} from "../../lib/validation.js";

const MYSQL_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/;

function formatDhakaDateTime(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second}`;
}

const optionalAsOfSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .refine((value) => {
      if (MYSQL_DATETIME_REGEX.test(value)) {
        const parsed = new Date(`${value.replace(" ", "T")}+06:00`);
        return !Number.isNaN(parsed.getTime());
      }
      const parsed = new Date(value);
      return !Number.isNaN(parsed.getTime());
    }, "asOf must be a valid ISO-8601 datetime or YYYY-MM-DD HH:mm:ss.")
    .transform((value) => {
      if (MYSQL_DATETIME_REGEX.test(value)) {
        return value.replace("T", " ");
      }
      return formatDhakaDateTime(new Date(value));
    })
    .optional(),
);

export const runFraudRulesSchema = z.preprocess(
  (value) => (value === undefined ? {} : value),
  z
    .object({
      asOf: optionalAsOfSchema,
    })
    .strict(),
);

export const alertIdParamsSchema = z
  .object({
    id: positiveIdSchema("Alert ID"),
  })
  .strict();

export const listAlertsQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(ALERT_STATUSES)).optional(),
    ),
    rule: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(RISK_RULES)).optional(),
    ),
    severity: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(RISK_SEVERITIES)).optional(),
    ),
    from: optionalDateSchema,
    to: optionalDateSchema,
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(60, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The start date must be on or before the end date.",
    path: ["from"],
  });

export const updateAlertSchema = z
  .object({
    status: z.enum([ALERT_STATUSES.DISMISSED, ALERT_STATUSES.CONFIRMED]),
    reason: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .min(3, "Reason must be at least 3 characters.")
        .max(255, "Reason must not exceed 255 characters.")
        .optional(),
    ),
  })
  .strict()
  .refine(
    (body) => body.status !== ALERT_STATUSES.DISMISSED || Boolean(body.reason),
    {
      message: "Provide a reason when dismissing an alert.",
      path: ["reason"],
    },
  );

export const caseIdParamsSchema = z
  .object({
    id: positiveIdSchema("Case ID"),
  })
  .strict();

export const listCasesQuerySchema = z
  .object({
    status: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(CASE_STATUSES)).optional(),
    ),
    outcome: z.preprocess(
      emptyToUndefined,
      z.enum(Object.values(CASE_OUTCOMES)).optional(),
    ),
    assignedAnalystId: optionalPositiveIntSchema(),
    search: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(40, "Search term is too long.").optional(),
    ),
    page: optionalPositiveIntSchema(),
    pageSize: optionalPositiveIntSchema(100),
  })
  .strict();

export const createCaseSchema = z
  .object({
    alertIds: z
      .array(positiveIdSchema("Alert ID"))
      .min(1, "Select at least one alert.")
      .max(50, "Cannot attach more than 50 alerts at once.")
      .transform((ids) => [...new Set(ids)]),
    note: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .min(2, "Note must be at least 2 characters.")
        .max(1000, "Note is too long.")
        .optional(),
    ),
  })
  .strict();

export const updateCaseSchema = z
  .object({
    assignedAnalystId: z
      .union([positiveIdSchema("Analyst ID"), z.null()])
      .optional(),
    status: z
      .enum([CASE_STATUSES.OPEN, CASE_STATUSES.INVESTIGATING])
      .optional(),
  })
  .strict()
  .refine(
    (body) => body.assignedAnalystId !== undefined || body.status !== undefined,
    {
      message: "Provide assignedAnalystId or status to update.",
    },
  );

export const addCaseEventSchema = z
  .object({
    body: z
      .string()
      .trim()
      .min(2, "Event note must be at least 2 characters.")
      .max(2000, "Event note is too long."),
  })
  .strict();

export const closeCaseSchema = z
  .object({
    outcome: z.enum(Object.values(CASE_OUTCOMES)),
    note: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .min(2, "Closing note must be at least 2 characters.")
        .max(1000, "Closing note is too long.")
        .optional(),
    ),
  })
  .strict();
