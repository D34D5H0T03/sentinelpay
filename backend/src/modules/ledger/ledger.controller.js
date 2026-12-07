import {
  getJournalDetail,
  getLedgerAccounts,
  getTrialBalance,
} from "./ledger.service.js";

// GET /api/ledger/accounts
export async function listAccounts(req, res) {
  const accounts = await getLedgerAccounts();

  return res.status(200).json(accounts);
}

// GET /api/ledger/trial-balance
export async function trialBalance(req, res) {
  const result = await getTrialBalance();

  return res.status(200).json(result);
}

// GET /api/ledger/journals/:id
export async function getJournal(req, res) {
  const journal = await getJournalDetail(req.validated.params.id);

  return res.status(200).json(journal);
}
