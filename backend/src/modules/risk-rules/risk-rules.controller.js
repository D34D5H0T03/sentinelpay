import {
  getRiskRuleParams,
  listRiskRules,
  replaceRiskParams,
  updateRiskRule,
} from "./risk-rules.service.js";

// GET /api/risk-rules
export async function list(req, res) {
  const rules = await listRiskRules();

  return res.status(200).json(rules);
}

// PATCH /api/risk-rules/:id
export async function update(req, res) {
  const rule = await updateRiskRule(
    req.user,
    req.validated.params.id,
    req.validated.body,
  );

  return res.status(200).json(rule);
}

// GET /api/risk-rules/:id/params
export async function getParams(req, res) {
  const params = await getRiskRuleParams(req.validated.params.id);

  return res.status(200).json(params);
}

// PUT /api/risk-rules/:id/params
export async function putParams(req, res) {
  const params = await replaceRiskParams(
    req.user,
    req.validated.params.id,
    req.validated.body.params,
  );

  return res.status(200).json(params);
}
