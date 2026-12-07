import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { create, list, remove, update } from "./fees.controller.js";
import {
  createFeeRuleSchema,
  feeRuleIdParamsSchema,
  updateFeeRuleSchema,
} from "./fees.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.ADMIN));

router.get("/", list);

router.post("/", validate(createFeeRuleSchema), create);

router.patch(
  "/:id",
  validate(feeRuleIdParamsSchema, "params"),
  validate(updateFeeRuleSchema),
  update,
);

router.delete("/:id", validate(feeRuleIdParamsSchema, "params"), remove);

export default router;
