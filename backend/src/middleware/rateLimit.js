import { rateLimit } from "express-rate-limit";
import { AppError } from "../lib/errors.js";

export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,

  // Maximum 10 requests per IP in 15 minutes.
  limit: 10,

  standardHeaders: true,
  legacyHeaders: false,

  handler: (req, res, next) => {
    next(new AppError("RATE_LIMITED"));
  },
});
