import {
  createAdminWalletLimit,
  createAgent,
  createStaffUser,
  endAdminWalletLimit,
  getAdminAgents,
  getAdminDashboard,
  getAdminGlobalLimits,
  getAdminHolders,
  getAdminTransactions,
  getAdminUserDetail,
  getAdminUsers,
  getAdminWalletLimits,
  getAdminWallets,
  loadFloat,
  removeFutureAdminWalletLimit,
  replaceAdminUserRoles,
  reverseAdminTransaction,
  updateAdminGlobalLimits,
  updateAdminHolderKyc,
  updateAdminUserStatus,
  updateAdminWalletStatus,
  updateAgentProfile,
} from "./admin.service.js";

// POST /api/admin/float-load
export async function postFloatLoad(req, res) {
  const { httpStatus, transaction } = await loadFloat(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// GET /api/admin/dashboard
export async function dashboard(req, res) {
  const result = await getAdminDashboard();

  return res.status(200).json(result);
}

// GET /api/admin/transactions
export async function listTransactions(req, res) {
  const result = await getAdminTransactions(req.validated.query);

  return res.status(200).json(result);
}

// GET /api/admin/users
export async function listUsers(req, res) {
  const result = await getAdminUsers(req.validated.query);

  return res.status(200).json(result);
}

// GET /api/admin/users/:id
export async function getUser(req, res) {
  const result = await getAdminUserDetail(req.validated.params.id);

  return res.status(200).json(result);
}

// POST /api/admin/users
export async function postUser(req, res) {
  const created = await createStaffUser(req.user, req.validated.body);

  return res.status(201).json(created);
}

// PATCH /api/admin/users/:id
export async function patchUserStatus(req, res) {
  const updated = await updateAdminUserStatus(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// PUT /api/admin/users/:id/roles
export async function putUserRoles(req, res) {
  const updated = await replaceAdminUserRoles(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// GET /api/admin/holders
export async function listHolders(req, res) {
  const result = await getAdminHolders(req.validated.query);

  return res.status(200).json(result);
}

// PATCH /api/admin/holders/:id/kyc
export async function patchHolderKyc(req, res) {
  const updated = await updateAdminHolderKyc(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// GET /api/admin/agents
export async function listAgents(req, res) {
  const result = await getAdminAgents();

  return res.status(200).json(result);
}

// POST /api/admin/agents
export async function postAgent(req, res) {
  const created = await createAgent(req.user, req.validated.body);

  return res.status(201).json(created);
}

// PATCH /api/admin/agents/:id
export async function patchAgent(req, res) {
  const updated = await updateAgentProfile(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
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

// GET /api/admin/global-limits
export async function getGlobalLimits(req, res) {
  const limits = await getAdminGlobalLimits();

  return res.status(200).json(limits);
}

// PUT /api/admin/global-limits/:kycStatus
export async function putGlobalLimits(req, res) {
  const updated = await updateAdminGlobalLimits(
    req.user,
    req.validated.params.kycStatus,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// POST /api/admin/transactions/:id/reverse
export async function postReverseTransaction(req, res) {
  const reversal = await reverseAdminTransaction(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(201).json(reversal);
}
