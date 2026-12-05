import { getReferenceData } from "./reference.service.js";

// GET /api/reference
export async function getReference(req, res) {
  const data = await getReferenceData();

  return res.status(200).json(data);
}
