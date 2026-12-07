import { z } from "zod";

import {
  idempotencyKeySchema,
  moneyInputSchema,
  walletNoSchema,
} from "../../lib/validation.js";

export const floatLoadSchema = z
  .object({
    agentWalletNo: walletNoSchema,
    amount: moneyInputSchema,
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
