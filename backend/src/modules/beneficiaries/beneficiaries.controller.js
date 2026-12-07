import {
  createBeneficiary,
  listBeneficiaries,
  removeBeneficiary,
  updateBeneficiary,
} from "./beneficiaries.service.js";

// GET /api/beneficiaries
export async function list(req, res) {
  const items = await listBeneficiaries(req.user);

  return res.status(200).json(items);
}

// POST /api/beneficiaries
export async function create(req, res) {
  const created = await createBeneficiary(req.user, req.validated.body);

  return res.status(201).json(created);
}

// PATCH /api/beneficiaries/:id
export async function update(req, res) {
  const updated = await updateBeneficiary(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// DELETE /api/beneficiaries/:id
export async function remove(req, res) {
  const result = await removeBeneficiary(req.user, req.validated.params.id);

  return res.status(200).json(result);
}
