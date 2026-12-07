import { listAuditLogs } from "./audit.service.js";

// GET /api/audit-logs
export async function list(req, res) {
  const result = await listAuditLogs(req.validated.query);

  return res.status(200).json(result);
}
