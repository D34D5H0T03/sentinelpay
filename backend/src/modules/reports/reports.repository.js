import { mapRows } from "../../lib/case.js";

// Aggregate COMPLETED transaction volume, fees, and counts grouped by Dhaka calendar day.
export async function findDailyVolume(executor, { from, to }) {
  const [rows] = await executor.execute(
    `SELECT
       DATE_FORMAT(t.completed_at, '%Y-%m-%d') AS report_date,
       COUNT(*) AS transaction_count,
       COALESCE(SUM(t.amount), 0.00) AS total_volume,
       COALESCE(SUM(t.fee_amount), 0.00) AS total_fees
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE t.status = 'COMPLETED'
       AND tt.code <> 'REVERSAL'
       AND t.completed_at >= CONCAT(?, ' 00:00:00')
       AND t.completed_at < DATE_ADD(?, INTERVAL 1 DAY)
     GROUP BY DATE_FORMAT(t.completed_at, '%Y-%m-%d')
     ORDER BY report_date ASC`,
    [from, to],
  );

  return mapRows(rows).map((row) => ({
    date: row.reportDate,
    transactionCount: Number(row.transactionCount),
    totalVolume: row.totalVolume,
    totalFees: row.totalFees,
  }));
}

// Aggregate COMPLETED fee revenue grouped by transaction type.
export async function findFeeRevenueByType(executor, { from, to }) {
  const conditions = ["t.status = 'COMPLETED'", "tt.code <> 'REVERSAL'"];
  const params = [];

  if (from) {
    conditions.push("t.completed_at >= CONCAT(?, ' 00:00:00')");
    params.push(from);
  }

  if (to) {
    conditions.push("t.completed_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(to);
  }

  const whereClause = conditions.join(" AND ");

  const [rows] = await executor.execute(
    `SELECT
       tt.code AS type_code,
       tt.name AS type_name,
       COUNT(*) AS transaction_count,
       COALESCE(SUM(t.amount), 0.00) AS total_amount,
       COALESCE(SUM(t.fee_amount), 0.00) AS total_fee_revenue
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE ${whereClause}
     GROUP BY tt.type_id, tt.code, tt.name
     ORDER BY tt.type_id ASC`,
    params,
  );

  return mapRows(rows).map((row) => ({
    typeCode: row.typeCode,
    typeName: row.typeName,
    transactionCount: Number(row.transactionCount),
    totalAmount: row.totalAmount,
    totalFeeRevenue: row.totalFeeRevenue,
  }));
}
