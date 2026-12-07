import {
  getDailyVolumeReport,
  getFeeRevenueReport,
} from "./reports.service.js";

// GET /api/reports/daily-volume
export async function dailyVolume(req, res) {
  const report = await getDailyVolumeReport(req.validated.query);

  return res.status(200).json(report);
}

// GET /api/reports/fee-revenue
export async function feeRevenue(req, res) {
  const report = await getFeeRevenueReport(req.validated.query);

  return res.status(200).json(report);
}
