import { AppError } from "../lib/errors.js";

export function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join(".") : source,

        message: issue.message,
      }));

      return next(
        new AppError("VALIDATION_ERROR", {
          details,
        }),
      );
    }

    // Keep validated input separate from the original request.
    req.validated = {
      ...req.validated,
      [source]: result.data,
    };

    next();
  };
}
