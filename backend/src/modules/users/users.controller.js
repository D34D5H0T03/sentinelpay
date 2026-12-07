import { changeMyPassword, updateMyProfile } from "./users.service.js";

// PATCH /api/me
export async function updateProfile(req, res) {
  const profile = await updateMyProfile(req.user, req.validated.body);

  return res.status(200).json(profile);
}

// PATCH /api/me/password
export async function changePassword(req, res) {
  const result = await changeMyPassword(req.user, req.validated.body);

  return res.status(200).json(result);
}
