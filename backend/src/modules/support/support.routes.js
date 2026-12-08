import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import {
  getMySupportRequests,
  getSupportQueue,
  patchCancelSupportRequest,
  patchResolveSupportRequest,
  postSupportRequest,
} from "./support.controller.js";
import {
  createSupportRequestSchema,
  listSupportRequestsQuerySchema,
  resolveSupportRequestSchema,
  supportQueueQuerySchema,
  supportRequestIdParamsSchema,
} from "./support.schemas.js";

const router = Router();

router.use(authenticate);

// Staff queue route must come before /:id routes.
router.get(
  "/queue",
  requireRole(ROLES.ADMIN, ROLES.FRAUD_ANALYST),
  validate(supportQueueQuerySchema, "query"),
  getSupportQueue,
);

router.get(
  "/",
  requireRole(ROLES.CUSTOMER),
  validate(listSupportRequestsQuerySchema, "query"),
  getMySupportRequests,
);

router.post(
  "/",
  requireRole(ROLES.CUSTOMER),
  validate(createSupportRequestSchema),
  postSupportRequest,
);

router.patch(
  "/:id/cancel",
  requireRole(ROLES.CUSTOMER),
  validate(supportRequestIdParamsSchema, "params"),
  patchCancelSupportRequest,
);

router.patch(
  "/:id/resolve",
  requireRole(ROLES.ADMIN, ROLES.FRAUD_ANALYST),
  validate(supportRequestIdParamsSchema, "params"),
  validate(resolveSupportRequestSchema),
  patchResolveSupportRequest,
);

export default router;
