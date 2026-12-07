import { Router } from "express";

import { ROLES } from "../../lib/constants.js";
import { authenticate } from "../../middleware/authenticate.js";
import { requireRole } from "../../middleware/requireRole.js";
import { validate } from "../../middleware/validate.js";

import { create, list, remove, update } from "./beneficiaries.controller.js";
import {
  beneficiaryIdParamsSchema,
  createBeneficiarySchema,
  updateBeneficiarySchema,
} from "./beneficiaries.schemas.js";

const router = Router();

router.use(authenticate);
router.use(requireRole(ROLES.CUSTOMER));

router.get("/", list);

router.post("/", validate(createBeneficiarySchema), create);

router.patch(
  "/:id",
  validate(beneficiaryIdParamsSchema, "params"),
  validate(updateBeneficiarySchema),
  update,
);

router.delete(
  "/:id",
  validate(beneficiaryIdParamsSchema, "params"),
  remove,
);

export default router;
