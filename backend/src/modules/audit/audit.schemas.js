import { z } from "zod";

import {
  emptyToUndefined,
  optionalDateSchema,
  optionalPositiveIntSchema,
} from "../../lib/validation.js";

export const listAuditLogsQuerySchema = z
  .object({
    action: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(50, "Action filter is too long.").optional(),
    ),
    entityType: z.preprocess(
      emptyToUndefined,
      z.string().trim().max(50, "Entity type filter is too long.").optional(),
    ),
    entityId: optionalPositiveIntSchema(),
    actorUserId: optionalPositiveIntSchema(),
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
