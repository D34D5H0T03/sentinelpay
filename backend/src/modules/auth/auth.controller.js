import { env } from "../../config/env.js";

import {
  AUTH_COOKIE_NAME,
  AUTH_COOKIE_MAX_AGE_MS,
} from "../../lib/constants.js";

import { registerCustomer, loginUser } from "./auth.service.js";

// Shared cookie settings.
function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.nodeEnv === "production",
    sameSite: "lax",
    path: "/api",
  };
}

// POST /api/auth/register
export async function register(req, res) {
  const result = await registerCustomer(req.validated.body);

  return res.status(201).json(result);
}

// POST /api/auth/login
export async function login(req, res) {
  const { phone, password } = req.validated.body;

  const { token, user } = await loginUser(phone, password);

  // Store the JWT in an httpOnly cookie.
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...cookieOptions(),
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  });

  return res.status(200).json({
    id: user.id,
    fullName: user.holder?.fullName ?? null,
    roles: user.roles,
  });
}

// POST /api/auth/logout
export function logout(req, res) {
  res.clearCookie(AUTH_COOKIE_NAME, cookieOptions());

  return res.status(200).json({
    message: "Logged out successfully.",
  });
}

// GET /api/auth/me
export function getMe(req, res) {
  const { id, phone, email, status, createdAt, lastLoginAt, roles, holder } = req.user;

  return res.status(200).json({
    id,
    phone,
    email,
    status,
    createdAt,
    lastLoginAt,
    roles,
    holder,
  });
}
