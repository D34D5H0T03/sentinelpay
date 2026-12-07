import {
  addFraudCaseEvent,
  closeFraudCase,
  createFraudCase,
  getFraudAlertDetail,
  getFraudAlerts,
  getFraudCaseDetail,
  getFraudCases,
  getFraudStats,
  runFraudDetection,
  updateFraudAlertStatus,
  updateFraudCase,
} from "./fraud.service.js";

// POST /api/fraud/run
export async function postRunFraudRules(req, res) {
  const result = await runFraudDetection(req.user, req.validated.body);

  return res.status(200).json(result);
}

// GET /api/fraud/alerts
export async function listAlerts(req, res) {
  const result = await getFraudAlerts(req.validated.query);

  return res.status(200).json(result);
}

// GET /api/fraud/alerts/:id
export async function getAlert(req, res) {
  const result = await getFraudAlertDetail(req.validated.params.id);

  return res.status(200).json(result);
}

// PATCH /api/fraud/alerts/:id
export async function patchAlert(req, res) {
  const updated = await updateFraudAlertStatus(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// GET /api/fraud/cases
export async function listCases(req, res) {
  const result = await getFraudCases(req.validated.query);

  return res.status(200).json(result);
}

// POST /api/fraud/cases
export async function postCase(req, res) {
  const created = await createFraudCase(req.user, req.validated.body);

  return res.status(201).json(created);
}

// GET /api/fraud/cases/:id
export async function getCase(req, res) {
  const result = await getFraudCaseDetail(req.validated.params.id);

  return res.status(200).json(result);
}

// PATCH /api/fraud/cases/:id
export async function patchCase(req, res) {
  const updated = await updateFraudCase(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(updated);
}

// POST /api/fraud/cases/:id/events
export async function postCaseEvent(req, res) {
  const event = await addFraudCaseEvent(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(201).json(event);
}

// POST /api/fraud/cases/:id/close
export async function postCloseCase(req, res) {
  const closed = await closeFraudCase(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(closed);
}

// GET /api/fraud/stats
export async function getStats(req, res) {
  const result = await getFraudStats();

  return res.status(200).json(result);
}
