import { z } from "zod";

// Accepts either a positive integer journal_id (e.g., "3") or a reference_no (e.g., "TX-9A3F...").
export const journalLookupParamsSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1, "Journal ID or transaction reference is required.")
      .max(40, "Journal identifier is too long.")
      .regex(
        /^(?:[1-9]\d*|TX-[A-Za-z0-9_-]+)$/i,
        "Provide a positive journal ID or TX- reference number.",
      ),
  })
  .strict();
