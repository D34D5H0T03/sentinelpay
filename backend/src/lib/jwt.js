import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import { AUTH_TOKEN_EXPIRES_IN } from "./constants.js";

const JWT_ISSUER = "sentinelpay";
const JWT_AUDIENCE = "sentinelpay-api";

// Issue a token containing the user's ID as its subject.
export function signAuthToken(userId) {
  return jwt.sign({}, env.jwtSecret, {
    subject: String(userId),
    expiresIn: AUTH_TOKEN_EXPIRES_IN,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}

// Verify the token and return its decoded payload.
export function verifyAuthToken(token) {
  return jwt.verify(token, env.jwtSecret, {
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
}
