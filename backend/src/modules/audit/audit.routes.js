import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { list } from "./audit.controller.js";
import { listAuditLogsQuerySchema } from "./audit.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN, ROLES.AUDITOR));

router.get("/", validate(listAuditLogsQuerySchema, "query"), list);

export default router;
