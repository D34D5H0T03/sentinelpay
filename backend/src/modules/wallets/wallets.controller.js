import {
  clearWalletSelfLimit,
  getGlobalLimitSchedule,
  getWalletDetail,
  getWalletStatement,
  listMyWallets,
  lookupWallet as lookupWalletByNo,
  openAdditionalWallet,
  renameWallet as renameOwnedWallet,
  updateWalletSelfLimits,
} from "./wallets.service.js";

// GET /api/wallets
export async function listWallets(req, res) {
  const wallets = await listMyWallets(req.user);

  return res.status(200).json(wallets);
}

// POST /api/wallets
export async function openWallet(req, res) {
  const wallet = await openAdditionalWallet(req.user, req.validated.body);

  return res.status(201).json(wallet);
}

// GET /api/wallets/lookup?walletNo=
export async function lookupWallet(req, res) {
  const result = await lookupWalletByNo(req.validated.query.walletNo);

  return res.status(200).json(result);
}

// GET /api/wallets/:id
export async function getWallet(req, res) {
  const wallet = await getWalletDetail(req.user, req.validated.params.id);

  return res.status(200).json(wallet);
}

// PATCH /api/wallets/:id
export async function renameWallet(req, res) {
  const wallet = await renameOwnedWallet(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(wallet);
}

// GET /api/wallets/:id/statement
export async function getStatement(req, res) {
  const statement = await getWalletStatement(
    req.user,
    req.validated.params.id,
    req.validated.query,
  );

  return res.status(200).json(statement);
}

// GET /api/wallets/global-limits
export async function getGlobalLimits(req, res) {
  const schedule = await getGlobalLimitSchedule();

  return res.status(200).json(schedule);
}

// PUT /api/wallets/:id/self-limits
export async function putSelfLimits(req, res) {
  const detail = await updateWalletSelfLimits(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(detail);
}

// DELETE /api/wallets/:id/self-limits/:type
export async function deleteSelfLimit(req, res) {
  const detail = await clearWalletSelfLimit(
    req.user,
    req.validated.params.id,
    req.validated.params.type,
  );

  return res.status(200).json(detail);
}
