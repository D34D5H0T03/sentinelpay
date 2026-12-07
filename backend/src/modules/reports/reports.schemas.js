import { z } from "zod";

import { optionalDateSchema } from "../../lib/validation.js";

export const reportDateRangeQuerySchema = z
  .object({
    from: optionalDateSchema,
    to: optionalDateSchema,
  })
  .strict()
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    message: "The start date must be on or before the end date.",
    path: ["from"],
  });
