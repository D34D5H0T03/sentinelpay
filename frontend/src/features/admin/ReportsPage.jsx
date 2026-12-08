import React, { useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import MoneyText from '../../components/ui/MoneyText';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useTheme } from '../../theme/ThemeContext';
import { useAsync } from '../../lib/useAsync';
import * as reportsApi from '../../api/reports';
import { getDhakaToday, addDaysToDateString } from '../../lib/format';
import { TRANSACTION_TYPE_LABELS } from '../../lib/constants';

function daysBetweenInclusive(fromStr, toStr) {
  const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
  const toDate = new Date(`${toStr}T00:00:00.000Z`);
  return Math.floor((toDate - fromDate) / 86400000) + 1;
}

export default function ReportsPage() {
  const { isDark } = useTheme();
  const defaultTo = getDhakaToday();
  const defaultFrom = addDaysToDateString(defaultTo, -13);

  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);

  const spanTooLarge = Boolean(from && to && from <= to && daysBetweenInclusive(from, to) > 366);
  const invertedRange = Boolean(from && to && from > to);

  const {
    data: reportData,
    loading,
    error,
    reload,
  } = useAsync(async () => {
    if (invertedRange || spanTooLarge) {
      return {
        volumeReport: { from, to, summary: { total_count: 0, total_volume: '0.00', total_fees: '0.00' }, days: [] },
        feeReport: { from, to, total_fee_revenue: '0.00', by_type: [] },
      };
    }
    const [volumeReport, feeReport] = await Promise.all([
      reportsApi.getDailyVolume({ from: from || undefined, to: to || undefined }),
      reportsApi.getFeeRevenue({ from: from || undefined, to: to || undefined }),
    ]);
    return { volumeReport, feeReport };
  }, [from, to]);

  const handleResetFilters = () => {
    setFrom(defaultFrom);
    setTo(defaultTo);
  };

  const chartColorPrimary = isDark ? '#3B82F6' : '#0052FF';
  const gridColor = isDark ? '#27272A' : '#E2E4E9';
  const tickColor = isDark ? '#A1A1AA' : '#5E6470';

  const volumeReport = reportData?.volumeReport;
  const feeReport = reportData?.feeReport;
  const dailyRows = volumeReport?.days ? [...volumeReport.days].reverse() : [];
  const feeRows = feeReport?.by_type || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform financial reports"
        subtitle="Daily transaction throughput and fee revenue breakdown across transaction types"
      />

      <FilterBar onReset={handleResetFilters}>
        <Input
          label="From date"
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => {
            const nextFrom = e.target.value;
            setFrom(nextFrom);
            if (to && nextFrom && nextFrom > to) setTo('');
          }}
          className="w-40"
        />

        <Input
          label="To date"
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => {
            const nextTo = e.target.value;
            if (from && nextTo && nextTo < from) setFrom('');
            setTo(nextTo);
          }}
          className="w-40"
        />
      </FilterBar>

      {spanTooLarge && (
        <div className="p-3 rounded-[6px] bg-danger-bg border border-danger/30 text-14 text-danger">
          Report date range cannot exceed 366 days. Narrow the From or To date.
        </div>
      )}

      {loading && !reportData ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Skeleton variant="rect" height={84} />
            <Skeleton variant="rect" height={84} />
            <Skeleton variant="rect" height={84} />
          </div>
          <Skeleton variant="rect" height={280} />
          <Skeleton variant="table" rows={5} />
        </div>
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load financial reports"
          onRetry={reload}
        />
      ) : (
        <>
          {/* Summary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card>
              <span className="text-12 font-medium text-text-muted uppercase tracking-wider">
                Completed transactions
              </span>
              <div className="text-24 font-semibold text-text mt-1 tabular-nums">
                {volumeReport?.summary?.total_count ?? 0}
              </div>
              <span className="text-12 text-text-muted mt-1 block">
                {volumeReport?.from} to {volumeReport?.to}
              </span>
            </Card>

            <Card>
              <span className="text-12 font-medium text-text-muted uppercase tracking-wider">
                Completed volume
              </span>
              <div className="mt-1">
                <MoneyText
                  amount={volumeReport?.summary?.total_volume || '0.00'}
                  size="24"
                  weight="semibold"
                />
              </div>
              <span className="text-12 text-text-muted mt-1 block">Excluding reversals</span>
            </Card>

            <Card>
              <span className="text-12 font-medium text-text-muted uppercase tracking-wider">
                Total fee revenue
              </span>
              <div className="mt-1">
                <MoneyText
                  amount={feeReport?.total_fee_revenue || '0.00'}
                  size="24"
                  weight="semibold"
                />
              </div>
              <span className="text-12 text-text-muted mt-1 block">Collected across all channels</span>
            </Card>
          </div>

          {/* Daily Volume Trend Chart */}
          <Card
            title="Daily volume trend"
            subtitle={`Completed transaction volume from ${volumeReport?.from} to ${volumeReport?.to}`}
          >
            <div className="h-64 mt-2">
              {!volumeReport?.days?.length ? (
                <div className="h-full flex items-center justify-center text-14 text-text-muted">
                  No daily volume data in the selected range.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={volumeReport.days}
                    margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 12, fill: tickColor }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 12, fill: tickColor }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(val) =>
                        val >= 1000 ? `৳${(val / 1000).toFixed(0)}k` : `৳${val}`
                      }
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#18181B' : '#FFFFFF',
                        borderColor: gridColor,
                        borderRadius: '6px',
                        fontSize: '12px',
                      }}
                      formatter={(val) => [`৳ ${Number(val).toLocaleString()}`, 'Volume']}
                    />
                    <Bar dataKey="volume" fill={chartColorPrimary} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>

          {/* Fee Revenue by Transaction Type */}
          <Card
            title="Fee revenue by transaction type"
            subtitle="Completed transactions grouped by operation channel"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-14 border-collapse">
                <thead className="bg-surface-subtle border-b border-border text-12 font-medium text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Transaction type</th>
                    <th className="px-4 py-2.5 text-right">Completed count</th>
                    <th className="px-4 py-2.5 text-right">Gross principal</th>
                    <th className="px-4 py-2.5 text-right">Fee revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {feeRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-text-muted text-14">
                        No completed fee-bearing transactions in the selected range.
                      </td>
                    </tr>
                  ) : (
                    feeRows.map((row) => (
                      <tr key={row.type_code} className="hover:bg-surface-subtle">
                        <td className="px-4 py-3 font-medium text-text">
                          {TRANSACTION_TYPE_LABELS[row.type_code] || row.type_name || row.type_code}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-text">
                          {row.transaction_count}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <MoneyText amount={row.total_amount} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <MoneyText amount={row.total_fee_revenue} weight="semibold" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Daily Breakdown Table */}
          <Card title="Daily volume ledger summary" subtitle="Most recent calendar days first">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-14 border-collapse">
                <thead className="bg-surface-subtle border-b border-border text-12 font-medium text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Dhaka date</th>
                    <th className="px-4 py-2.5 text-right">Completed count</th>
                    <th className="px-4 py-2.5 text-right">Total volume</th>
                    <th className="px-4 py-2.5 text-right">Total fees</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dailyRows.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-text-muted text-14">
                        No daily breakdown rows available.
                      </td>
                    </tr>
                  ) : (
                    dailyRows.map((d) => (
                      <tr key={d.date} className="hover:bg-surface-subtle">
                        <td className="px-4 py-2.5 font-mono text-12 text-text">{d.date}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-text">
                          {d.transaction_count}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <MoneyText amount={d.total_volume} weight="medium" />
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <MoneyText amount={d.total_fees} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
