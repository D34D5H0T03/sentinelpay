import { Router } from "express";

import { validate } from "../../middleware/validate.js";
import { authenticate } from "../../middleware/authenticate.js";
import { loginRateLimit } from "../../middleware/rateLimit.js";

import { registerSchema, loginSchema } from "./auth.schemas.js";

import { register, login, logout, getMe } from "./auth.controller.js";

const router = Router();

// Public registration.
router.post("/register", validate(registerSchema), register);

// Public login, protected by rate limiting.
router.post("/login", loginRateLimit, validate(loginSchema), login);

// Logout clears the cookie, even if it has expired.
router.post("/logout", logout);

// Return the currently authenticated user's information.
router.get("/me", authenticate, getMe);

export default router;
