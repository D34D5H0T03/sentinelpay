import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { postFloatLoad } from "./admin.controller.js";
import { floatLoadSchema } from "./admin.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));

router.post("/float-load", validate(floatLoadSchema), postFloatLoad);

export default router;
