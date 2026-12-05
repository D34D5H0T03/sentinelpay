import { db } from "../config/db.js";

import { AppError } from "../lib/errors.js";
import { AUTH_COOKIE_NAME } from "../lib/constants.js";

import { verifyAuthToken } from "../lib/jwt.js";
import { findAuthUserById } from "../modules/auth/auth.repository.js";

export async function authenticate(req, res, next) {
  const token = req.cookies?.[AUTH_COOKIE_NAME];

  // No authentication cookie.
  if (!token) {
    throw new AppError("UNAUTHENTICATED");
  }

  let payload;

  // Verify the token before querying the database.
  try {
    payload = verifyAuthToken(token);
  } catch {
    throw new AppError("UNAUTHENTICATED");
  }

  const userId = Number(payload.sub);

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new AppError("UNAUTHENTICATED");
  }

  // Retrieve fresh user information from MySQL.
  const user = await findAuthUserById(db, userId);

  // Inactive or deleted users cannot access protected endpoints.
  if (!user || user.status !== "ACTIVE") {
    throw new AppError("UNAUTHENTICATED");
  }

  // Attach the verified user to the request.
  req.user = user;

  next();
}
