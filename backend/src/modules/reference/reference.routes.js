import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { getReference } from "./reference.controller.js";

const router = Router();

// Available to any authenticated user regardless of role.
router.get("/", authenticate, getReference);

export default router;
