import { loadFloat } from "./admin.service.js";

// POST /api/admin/float-load
export async function postFloatLoad(req, res) {
  const { httpStatus, transaction } = await loadFloat(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}
