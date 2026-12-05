import { AppError } from "../lib/errors.js";
import { ROLES } from "../lib/constants.js";

const VALID_ROLES = new Set(Object.values(ROLES));

export function requireRole(...allowedRoles) {
  if (
    allowedRoles.length === 0 ||
    allowedRoles.some((role) => !VALID_ROLES.has(role))
  ) {
    throw new TypeError("requireRole received an invalid role.");
  }

  return (req, res, next) => {
    // Authentication must run before role authorization.
    if (!req.user) {
      return next(new AppError("UNAUTHENTICATED"));
    }

    const permitted = req.user.roles.some((role) =>
      allowedRoles.includes(role),
    );

    if (!permitted) {
      return next(new AppError("FORBIDDEN"));
    }

    next();
  };
}
