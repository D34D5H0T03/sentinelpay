import {
  getTransactionReceipt,
  listMyTransactions,
  quoteTransfer,
  sendMoney,
  transferBetweenOwnWallets,
} from "./transactions.service.js";

// GET /api/transactions/quote?type=&amount=
export async function quote(req, res) {
  const result = await quoteTransfer(req.validated.query);

  return res.status(200).json(result);
}

// POST /api/transactions/send
export async function send(req, res) {
  const { httpStatus, transaction } = await sendMoney(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// POST /api/transactions/self-transfer
export async function selfTransfer(req, res) {
  const { httpStatus, transaction } = await transferBetweenOwnWallets(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// GET /api/transactions
export async function list(req, res) {
  const result = await listMyTransactions(req.user, req.validated.query);

  return res.status(200).json(result);
}

// GET /api/transactions/:id
export async function getById(req, res) {
  const receipt = await getTransactionReceipt(
    req.user,
    req.validated.params.id,
  );

  return res.status(200).json(receipt);
}
