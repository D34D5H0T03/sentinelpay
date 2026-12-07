import { Router } from "express";

import { authenticate } from "../../middleware/authenticate.js";
import { validate } from "../../middleware/validate.js";

import { changePassword, updateProfile } from "./users.controller.js";
import { changePasswordSchema, updateMeSchema } from "./users.schemas.js";

const router = Router();

router.use(authenticate);

router.patch("/", validate(updateMeSchema), updateProfile);

router.patch(
  "/password",
  validate(changePasswordSchema),
  changePassword,
);

export default router;
