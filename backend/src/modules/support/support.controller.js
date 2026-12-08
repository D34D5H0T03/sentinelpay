import {
  cancelSupportRequest,
  createSupportRequest,
  listMySupportRequests,
  listSupportQueue,
  resolveSupportRequest,
} from "./support.service.js";

// GET /api/support-requests
export async function getMySupportRequests(req, res) {
  const data = await listMySupportRequests(req.user, req.query);
  return res.status(200).json(data);
}

// POST /api/support-requests
export async function postSupportRequest(req, res) {
  const created = await createSupportRequest(req.user, req.body);
  return res.status(201).json(created);
}

// PATCH /api/support-requests/:id/cancel
export async function patchCancelSupportRequest(req, res) {
  const updated = await cancelSupportRequest(req.user, req.params.id);
  return res.status(200).json(updated);
}

// GET /api/support-requests/queue
export async function getSupportQueue(req, res) {
  const data = await listSupportQueue(req.user, req.query);
  return res.status(200).json(data);
}

// PATCH /api/support-requests/:id/resolve
export async function patchResolveSupportRequest(req, res) {
  const updated = await resolveSupportRequest(req.user, req.params.id, req.body);
  return res.status(200).json(updated);
}
