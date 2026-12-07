import { db } from "../../config/db.js";
import { AppError } from "../../lib/errors.js";
import { addMoney } from "../../lib/money.js";

import {
  findDailyVolume,
  findFeeRevenueByType,
} from "./reports.repository.js";

function getDhakaToday() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function shiftDate(dateStr, deltaDays) {
  const date = new Date(`${dateStr}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

function listDateSequence(from, to) {
  const dates = [];
  let cursor = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);

  const maxSpanDays = 366;
  while (cursor <= end) {
    if (dates.length >= maxSpanDays) {
      throw new AppError("VALIDATION_ERROR", {
        message: "Date range cannot exceed 366 days.",
      });
    }
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return dates;
}

// Daily completed volume and fee totals over [from, to] (defaults to last 14 Dhaka days).
export async function getDailyVolumeReport(query = {}, conn = db) {
  const today = getDhakaToday();
  const to = query.to ?? today;
  const from = query.from ?? shiftDate(to, -13);

  const dateKeys = listDateSequence(from, to);
  const rows = await findDailyVolume(conn, { from, to });
  const byDate = new Map(rows.map((row) => [row.date, row]));

  let totalCount = 0;
  let totalVolume = "0.00";
  let totalFees = "0.00";

  const days = dateKeys.map((date) => {
    const entry = byDate.get(date) ?? {
      date,
      transactionCount: 0,
      totalVolume: "0.00",
      totalFees: "0.00",
    };

    totalCount += entry.transactionCount;
    totalVolume = addMoney(totalVolume, entry.totalVolume);
    totalFees = addMoney(totalFees, entry.totalFees);

    return entry;
  });

  return {
    from,
    to,
    summary: {
      totalCount,
      totalVolume,
      totalFees,
    },
    days,
  };
}

// Fee revenue grouped by transaction type over an optional date range.
export async function getFeeRevenueReport(query = {}, conn = db) {
  const from = query.from ?? null;
  const to = query.to ?? null;

  const byType = await findFeeRevenueByType(conn, { from, to });

  let totalFeeRevenue = "0.00";
  for (const row of byType) {
    totalFeeRevenue = addMoney(totalFeeRevenue, row.totalFeeRevenue);
  }

  return {
    from,
    to,
    totalFeeRevenue,
    byType,
  };
}
