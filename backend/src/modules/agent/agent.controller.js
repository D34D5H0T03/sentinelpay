import {
  cashIn,
  cashOut,
  getAgentDashboard,
  listAgentHistory,
  lookupCustomer as lookupCustomerByPhone,
} from "./agent.service.js";

// GET /api/agent/dashboard
export async function dashboard(req, res) {
  const result = await getAgentDashboard(req.user);

  return res.status(200).json(result);
}

// GET /api/agent/customers/lookup?phone=
export async function lookupCustomer(req, res) {
  const result = await lookupCustomerByPhone(req.validated.query.phone);

  return res.status(200).json(result);
}

// POST /api/agent/cash-in
export async function postCashIn(req, res) {
  const { httpStatus, transaction } = await cashIn(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// POST /api/agent/cash-out
export async function postCashOut(req, res) {
  const { httpStatus, transaction } = await cashOut(
    req.user,
    req.validated.body,
  );

  return res.status(httpStatus).json(transaction);
}

// GET /api/agent/transactions
export async function listTransactions(req, res) {
  const result = await listAgentHistory(req.user, req.validated.query);

  return res.status(200).json(result);
}
