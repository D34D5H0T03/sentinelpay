import {
  getFraudAlertDetail,
  getFraudAlerts,
  runFraudDetection,
  updateFraudAlertStatus,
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
