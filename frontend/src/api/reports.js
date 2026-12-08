import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';
import { toPaisa, fromPaisa } from '../lib/money';
import { getDhakaToday, addDaysToDateString } from '../lib/format';
import { TRANSACTION_TYPE_LABELS } from '../lib/constants';

export async function getDailyVolume({ from, to } = {}) {
  if (USE_MOCK) {
    await delay();
    const endStr = to || getDhakaToday();
    const startStr = from || addDaysToDateString(endStr, -13);

    const byDate = {};
    let cursor = startStr;
    let guard = 0;
    while (cursor <= endStr && guard < 366) {
      byDate[cursor] = { date: cursor, transactionCount: 0, volumePaisa: 0, feePaisa: 0 };
      cursor = addDaysToDateString(cursor, 1);
      guard += 1;
    }

    let totalCount = 0;
    let totalVolumePaisa = 0;
    let totalFeesPaisa = 0;

    db.transactions.forEach((t) => {
      if (t.status !== 'COMPLETED' || t.type_code === 'REVERSAL') return;
      const d = (t.completed_at || t.created_at || '').slice(0, 10);
      if (d < startStr || d > endStr) return;
      const amtPaisa = toPaisa(t.amount);
      const feePaisa = toPaisa(t.fee_amount);
      if (byDate[d]) {
        byDate[d].transactionCount += 1;
        byDate[d].volumePaisa += amtPaisa;
        byDate[d].feePaisa += feePaisa;
      }
      totalCount += 1;
      totalVolumePaisa += amtPaisa;
      totalFeesPaisa += feePaisa;
    });

    return {
      from: startStr,
      to: endStr,
      summary: {
        total_count: totalCount,
        total_volume: fromPaisa(totalVolumePaisa),
        total_fees: fromPaisa(totalFeesPaisa),
      },
      days: Object.values(byDate).map((d) => ({
        date: d.date,
        transaction_count: d.transactionCount,
        total_volume: fromPaisa(d.volumePaisa),
        total_fees: fromPaisa(d.feePaisa),
        volume: parseFloat(fromPaisa(d.volumePaisa)),
        fees: parseFloat(fromPaisa(d.feePaisa)),
      })),
    };
  }

  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();
  const res = await request('GET', qs ? `/reports/daily-volume?${qs}` : '/reports/daily-volume');

  return {
    from: res.from,
    to: res.to,
    summary: {
      total_count: res.summary?.totalCount ?? 0,
      total_volume: res.summary?.totalVolume ?? '0.00',
      total_fees: res.summary?.totalFees ?? '0.00',
    },
    days: (res.days || []).map((d) => ({
      date: d.date,
      transaction_count: d.transactionCount ?? 0,
      total_volume: d.totalVolume ?? '0.00',
      total_fees: d.totalFees ?? '0.00',
      volume: parseFloat(d.totalVolume ?? 0),
      fees: parseFloat(d.totalFees ?? 0),
    })),
  };
}

export async function getFeeRevenue({ from, to } = {}) {
  if (USE_MOCK) {
    await delay();
    const map = {};
    let totalFeePaisa = 0;

    db.transactions.forEach((t) => {
      if (t.status !== 'COMPLETED' || t.type_code === 'REVERSAL') return;
      const d = (t.completed_at || t.created_at || '').slice(0, 10);
      if (from && d < from) return;
      if (to && d > to) return;

      const code = t.type_code;
      if (!map[code]) {
        map[code] = {
          type_code: code,
          type_name: TRANSACTION_TYPE_LABELS[code] || code,
          transaction_count: 0,
          amountPaisa: 0,
          feePaisa: 0,
        };
      }
      const amtPaisa = toPaisa(t.amount);
      const feePaisa = toPaisa(t.fee_amount);
      map[code].transaction_count += 1;
      map[code].amountPaisa += amtPaisa;
      map[code].feePaisa += feePaisa;
      totalFeePaisa += feePaisa;
    });

    return {
      from: from || null,
      to: to || null,
      total_fee_revenue: fromPaisa(totalFeePaisa),
      by_type: Object.values(map).map((row) => ({
        type_code: row.type_code,
        type_name: row.type_name,
        transaction_count: row.transaction_count,
        total_amount: fromPaisa(row.amountPaisa),
        total_fee_revenue: fromPaisa(row.feePaisa),
      })),
    };
  }

  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();
  const res = await request('GET', qs ? `/reports/fee-revenue?${qs}` : '/reports/fee-revenue');

  return {
    from: res.from ?? null,
    to: res.to ?? null,
    total_fee_revenue: res.totalFeeRevenue ?? '0.00',
    by_type: (res.byType || []).map((row) => ({
      type_code: row.typeCode,
      type_name: row.typeName,
      transaction_count: row.transactionCount ?? 0,
      total_amount: row.totalAmount ?? '0.00',
      total_fee_revenue: row.totalFeeRevenue ?? '0.00',
    })),
  };
}
