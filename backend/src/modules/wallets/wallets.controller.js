import {
  getWalletDetail,
  getWalletStatement,
  listMyWallets,
  lookupWallet as lookupWalletByNo,
} from "./wallets.service.js";

// GET /api/wallets
export async function listWallets(req, res) {
  const wallets = await listMyWallets(req.user);

  return res.status(200).json(wallets);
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

// GET /api/wallets/:id/statement
export async function getStatement(req, res) {
  const statement = await getWalletStatement(
    req.user,
    req.validated.params.id,
    req.validated.query,
  );

  return res.status(200).json(statement);
}
