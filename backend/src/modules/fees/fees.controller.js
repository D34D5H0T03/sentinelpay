import {
  createFeeRule,
  listFeeRules,
  removeFeeRule,
  updateFeeRule,
} from "./fees.service.js";

// GET /api/admin/fee-rules
export async function list(req, res) {
  const rules = await listFeeRules();

  return res.status(200).json(rules);
}

// POST /api/admin/fee-rules
export async function create(req, res) {
  const rule = await createFeeRule(req.user, req.validated.body);

  return res.status(201).json(rule);
}

// PATCH /api/admin/fee-rules/:id
export async function update(req, res) {
  const rule = await updateFeeRule(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(rule);
}

// DELETE /api/admin/fee-rules/:id
export async function remove(req, res) {
  const result = await removeFeeRule(req.user, req.validated.params.id);

  return res.status(200).json(result);
}
