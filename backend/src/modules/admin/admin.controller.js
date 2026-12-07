import {
  createAdminWalletLimit,
  endAdminWalletLimit,
  getAdminWalletLimits,
  getAdminWallets,
  loadFloat,
  removeFutureAdminWalletLimit,
  updateAdminWalletStatus,
} from "./admin.service.js";

// POST /api/admin/float-load
export async function postFloatLoad(req, res) {
  const { httpStatus, transaction } = await loadFloat(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// GET /api/admin/wallets
export async function listWallets(req, res) {
  const result = await getAdminWallets(req.validated.query);

  return res.status(200).json(result);
}

// PATCH /api/admin/wallets/:id/status
export async function patchWalletStatus(req, res) {
  const wallet = await updateAdminWalletStatus(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(wallet);
}

// GET /api/admin/wallets/:id/limits
export async function listWalletLimits(req, res) {
  const limits = await getAdminWalletLimits(req.validated.params.id);

  return res.status(200).json(limits);
}

// POST /api/admin/wallets/:id/limits
export async function postWalletLimit(req, res) {
  const created = await createAdminWalletLimit(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(201).json(created);
}

// PATCH /api/admin/wallets/:id/limits
export async function patchWalletLimit(req, res) {
  const updated = await endAdminWalletLimit(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// DELETE /api/admin/wallets/:id/limits/:type/:from
export async function deleteWalletLimit(req, res) {
  const result = await removeFutureAdminWalletLimit(
    req.user,
    req.validated.params,
  );

  return res.status(200).json(result);
}
