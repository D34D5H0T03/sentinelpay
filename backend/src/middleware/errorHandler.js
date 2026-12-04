import { AppError } from "../lib/errors.js";

export function errorHandler(err, req, res, next) {
  // Let Express handle errors if the response has already started.
  if (res.headersSent) {
    return next(err);
  }

  let error = err;

  // Malformed JSON.
  if (err.type === "entity.parse.failed") {
    error = new AppError("VALIDATION_ERROR", {
      message: "Request body must contain valid JSON.",
      details: [
        {
          field: "body",
          message: "Request body must contain valid JSON.",
        },
      ],
      cause: err,
    });
  }

  // Request body exceeds the configured size limit.
  else if (err.type === "entity.too.large") {
    error = new AppError("VALIDATION_ERROR", {
      message: "Request body is too large.",
      details: [
        {
          field: "body",
          message: "Request body is too large.",
        },
      ],
      cause: err,
    });
  }

  // Convert unexpected errors into the standard INTERNAL error.
  if (!(error instanceof AppError)) {
    error = new AppError("INTERNAL", {
      cause: error,
    });
  }

  // Log internal errors without exposing their details to clients.
  if (error.status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
  }

  const response = {
    error: {
      code: error.code,
      message: error.message,
    },
  };

  // Validation errors may include field-level details.
  if (error.details !== undefined) {
    response.error.details = error.details;
  }

  return res.status(error.status).json(response);
}
