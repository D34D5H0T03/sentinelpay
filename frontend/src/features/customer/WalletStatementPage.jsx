import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Sliders } from 'lucide-react';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../auth/AuthContext';
import * as walletsApi from '../../api/wallets';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import MoneyText from '../../components/ui/MoneyText';
import StatusBadge from '../../components/ui/StatusBadge';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { formatDate, formatMoney } from '../../lib/format';
import { toPaisa, compareMoney } from '../../lib/money';
import { getErrorMessage } from '../../lib/errors';
import { isValidAmount } from '../../lib/validators';

export default function WalletStatementPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [page, setPage] = useState(1);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Personal self-limits modal state
  const [selfModalOpen, setSelfModalOpen] = useState(false);
  const [selfPerTxn, setSelfPerTxn] = useState('');
  const [selfDaily, setSelfDaily] = useState('');
  const [selfMonthly, setSelfMonthly] = useState('');
  const [savingSelf, setSavingSelf] = useState(false);
  const [clearingType, setClearingType] = useState(null);
  const [selfError, setSelfError] = useState('');

  const {
    data: wallet,
    loading: walletLoading,
    error: walletError,
    reload: reloadWallet,
  } = useAsync(() => walletsApi.getWallet(id), [id]);

  const {
    data: statement,
    loading: statementLoading,
    error: statementError,
    reload: reloadStatement,
  } = useAsync(
    () => {
      if (from && to && from > to) {
        return Promise.resolve({ items: [], page: 1, pageSize: 10, total: 0 });
      }
      return walletsApi.getStatement(id, { from, to, page, pageSize: 10 });
    },
    [id, page, from, to]
  );

  const loading = walletLoading || statementLoading;
  const error = walletError || statementError;

  if (loading && !statement) {
    return (
      <div className="space-y-6">
        <Skeleton variant="rect" height={140} />
        <Skeleton variant="table" rows={6} />
      </div>
    );
  }

  if (error && !wallet) {
    return (
      <ErrorState
        error={error}
        title="Could not load wallet statement"
        onRetry={() => {
          reloadWallet();
          reloadStatement();
        }}
      />
    );
  }

  const limits = wallet?.limits;
  const perTxnBand = limits?.per_txn ?? null;
  const dailyBand = limits?.daily ?? null;
  const monthlyBand = limits?.monthly ?? null;
  const hasAnyLimit = Boolean(perTxnBand || dailyBand || monthlyBand);

  const dailyMaxPaisa = dailyBand ? toPaisa(dailyBand.max) : 0;
  const monthlyMaxPaisa = monthlyBand ? toPaisa(monthlyBand.max) : 0;
  const dailyPct =
    dailyMaxPaisa > 0 && dailyBand
      ? Math.min(100, Math.round((toPaisa(dailyBand.used) / dailyMaxPaisa) * 100))
      : 0;
  const monthlyPct =
    monthlyMaxPaisa > 0 && monthlyBand
      ? Math.min(100, Math.round((toPaisa(monthlyBand.used) / monthlyMaxPaisa) * 100))
      : 0;

  const userRoles = user?.roles || [];
  const canEditSelfLimits =
    userRoles.includes('CUSTOMER') &&
    wallet?.wallet_type === 'PERSONAL' &&
    wallet?.status !== 'CLOSED' &&
    hasAnyLimit;

  const handleOpenSelfModal = () => {
    setSelfPerTxn(perTxnBand?.self_max || '');
    setSelfDaily(dailyBand?.self_max || '');
    setSelfMonthly(monthlyBand?.self_max || '');
    setSelfError('');
    setSelfModalOpen(true);
  };

  const handleSaveSelfLimits = async (e) => {
    e.preventDefault();
    if (savingSelf || !wallet) return;

    const cleanPerTxn = selfPerTxn.trim();
    const cleanDaily = selfDaily.trim();
    const cleanMonthly = selfMonthly.trim();

    const entries = [
      { key: 'per_txn', label: 'Per-transaction', value: cleanPerTxn, band: perTxnBand },
      { key: 'daily', label: 'Daily', value: cleanDaily, band: dailyBand },
      { key: 'monthly', label: 'Monthly', value: cleanMonthly, band: monthlyBand },
    ];

    const effective = {};
    for (const item of entries) {
      if (!item.band) continue;
      if (item.value === '') {
        effective[item.key] = item.band.ceiling_max ?? item.band.max;
        continue;
      }
      if (!isValidAmount(item.value)) {
        setSelfError(`${item.label} personal cap must be a valid amount greater than zero.`);
        return;
      }
      const ceiling = item.band.ceiling_max ?? item.band.max;
      if (compareMoney(item.value, ceiling) > 0) {
        setSelfError(`${item.label} personal cap cannot exceed ceiling (${formatMoney(ceiling)}).`);
        return;
      }
      effective[item.key] = item.value;
    }

    if (
      effective.per_txn &&
      effective.daily &&
      compareMoney(effective.per_txn, effective.daily) > 0
    ) {
      setSelfError('Effective per-transaction limit cannot exceed daily limit.');
      return;
    }
    if (
      effective.daily &&
      effective.monthly &&
      compareMoney(effective.daily, effective.monthly) > 0
    ) {
      setSelfError('Effective daily limit cannot exceed monthly limit.');
      return;
    }

    setSavingSelf(true);
    setSelfError('');
    try {
      await walletsApi.updateSelfLimits(wallet.wallet_id, {
        per_txn: cleanPerTxn === '' ? null : cleanPerTxn,
        daily: cleanDaily === '' ? null : cleanDaily,
        monthly: cleanMonthly === '' ? null : cleanMonthly,
      });
      showToast('Personal wallet limits updated.', 'success');
      setSelfModalOpen(false);
      await reloadWallet();
    } catch (err) {
      setSelfError(getErrorMessage(err));
    } finally {
      setSavingSelf(false);
    }
  };

  const handleClearSingleSelfLimit = async (limitType) => {
    if (!wallet || clearingType) return;
    setClearingType(limitType);
    setSelfError('');
    try {
      await walletsApi.clearSelfLimit(wallet.wallet_id, limitType);
      if (limitType === 'PER_TXN') setSelfPerTxn('');
      if (limitType === 'DAILY') setSelfDaily('');
      if (limitType === 'MONTHLY') setSelfMonthly('');
      showToast(`Cleared personal ${limitType.toLowerCase().replace('_', '-')} cap.`, 'success');
      await reloadWallet();
    } catch (err) {
      setSelfError(getErrorMessage(err));
    } finally {
      setClearingType(null);
    }
  };
  const backTarget = userRoles.includes('CUSTOMER')
    ? { to: '/dashboard', label: 'Back to Overview' }
    : userRoles.includes('ADMIN')
      ? { to: '/admin/wallets', label: 'Back to Wallets' }
      : { to: '/admin/transactions', label: 'Back to Transactions' };

  const columns = [
    {
      key: 'posted_at',
      header: 'Date & Time',
      render: (r) => <span className="text-12 text-text-muted">{formatDate(r.posted_at)}</span>,
    },
    {
      key: 'reference_no',
      header: 'Reference',
      render: (r) => (
        <Link
          to={r.transaction_id ? `/transactions/${r.transaction_id}` : '#'}
          className="font-mono text-12 text-primary hover:underline font-medium"
        >
          {r.reference_no}
        </Link>
      ),
    },
    {
      key: 'txn_type',
      header: 'Type',
      render: (r) => <span className="capitalize">{r.txn_type?.replace('_', ' ').toLowerCase()}</span>,
    },
    {
      key: 'description',
      header: 'Description',
      render: (r) => <span className="text-14 text-text">{r.description || '—'}</span>,
    },
    {
      key: 'debit',
      header: 'Debit',
      align: 'right',
      render: (r) => r.debit ? <MoneyText amount={r.debit} side="DEBIT" /> : '—',
    },
    {
      key: 'credit',
      header: 'Credit',
      align: 'right',
      render: (r) => r.credit ? <MoneyText amount={r.credit} side="CREDIT" /> : '—',
    },
    {
      key: 'running_balance',
      header: 'Running balance',
      align: 'right',
      render: (r) => <MoneyText amount={r.running_balance} weight="medium" />,
    },
  ];

  const handleResetFilters = () => {
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${wallet?.label || 'Wallet'} statement`}
        subtitle="Historical running statement derived strictly from double-entry ledger entries"
        backTo={backTarget.to}
        backLabel={backTarget.label}
      />

      {/* Header Info & Limits Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Wallet Key Data Card */}
        <Card className="lg:col-span-1">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-12 font-medium text-text-muted uppercase tracking-wider block">
                {wallet?.label}
              </span>
              <span className="text-14 font-mono text-text block mt-0.5">{wallet?.wallet_no}</span>
            </div>
            <StatusBadge status={wallet?.status} />
          </div>

          <div className="mt-4 pt-3 border-t border-border">
            <span className="text-12 text-text-muted block">Current derived balance</span>
            <MoneyText amount={wallet?.balance} size="28" weight="semibold" className="mt-1" />
          </div>
        </Card>

        {/* Limits Summary Card with simple thin bars */}
        <Card
          title="Wallet limits"
          subtitle="Effective limits (least of tier ceiling / admin override and your personal cap)"
          className="lg:col-span-2"
          action={
            <div className="flex flex-wrap items-center gap-2">
              {userRoles.includes('CUSTOMER') && wallet?.status === 'FROZEN' && (
                <Link
                  to={`/support?type=WALLET_UNFREEZE&walletId=${wallet.wallet_id}`}
                  className="inline-flex items-center px-2.5 py-1.5 rounded-[6px] border border-border bg-surface hover:bg-surface-subtle text-12 font-medium text-primary"
                >
                  Request unfreeze
                </Link>
              )}
              {canEditSelfLimits && (
                <>
                  <Link
                    to={`/support?type=LIMIT_INCREASE&walletId=${wallet.wallet_id}`}
                    className="inline-flex items-center px-2.5 py-1.5 rounded-[6px] border border-border bg-surface hover:bg-surface-subtle text-12 font-medium text-text"
                  >
                    Request higher limit
                  </Link>
                  <Button variant="secondary" size="sm" onClick={handleOpenSelfModal}>
                    <Sliders size={14} className="mr-1.5" />
                    Personal limits
                  </Button>
                </>
              )}
            </div>
          }
        >
          {!hasAnyLimit ? (
            <p className="text-13 text-text-muted">
              No personal transaction spending caps apply to this wallet.
            </p>
          ) : (
            <div className="space-y-3.5">
              {/* Per transaction */}
              {perTxnBand && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-12 mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-text">Per-transaction limit</span>
                      {perTxnBand.self_max && (
                        <span className="text-11 bg-primary-subtle text-primary px-1.5 py-0.5 rounded">
                          Personal cap
                        </span>
                      )}
                      {perTxnBand.admin_max && (
                        <span className="text-11 bg-surface-subtle text-text-muted border border-border px-1.5 py-0.5 rounded">
                          Admin override
                        </span>
                      )}
                    </div>
                    <span className="text-text-muted tabular-nums">
                      Max {formatMoney(perTxnBand.max)}
                      {perTxnBand.self_max && perTxnBand.ceiling_max
                        ? ` (Ceiling ${formatMoney(perTxnBand.ceiling_max)})`
                        : ''}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-neutral-bg rounded-full overflow-hidden">
                    <div className="h-full bg-primary" style={{ width: '100%' }} />
                  </div>
                </div>
              )}

              {/* Daily limit */}
              {dailyBand && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-12 mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-text">Daily limit</span>
                      {dailyBand.self_max && (
                        <span className="text-11 bg-primary-subtle text-primary px-1.5 py-0.5 rounded">
                          Personal cap
                        </span>
                      )}
                      {dailyBand.admin_max && (
                        <span className="text-11 bg-surface-subtle text-text-muted border border-border px-1.5 py-0.5 rounded">
                          Admin override
                        </span>
                      )}
                    </div>
                    <span className="text-text-muted tabular-nums">
                      Used {formatMoney(dailyBand.used)} of {formatMoney(dailyBand.max)} ({formatMoney(dailyBand.remaining)} remaining
                      {dailyBand.self_max && dailyBand.ceiling_max
                        ? ` · Ceiling ${formatMoney(dailyBand.ceiling_max)}`
                        : ''})
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-neutral-bg rounded-full overflow-hidden">
                    <div className="h-full bg-primary transition-all duration-150" style={{ width: `${dailyPct}%` }} />
                  </div>
                </div>
              )}

              {/* Monthly limit */}
              {monthlyBand && (
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-12 mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-text">Monthly limit</span>
                      {monthlyBand.self_max && (
                        <span className="text-11 bg-primary-subtle text-primary px-1.5 py-0.5 rounded">
                          Personal cap
                        </span>
                      )}
                      {monthlyBand.admin_max && (
                        <span className="text-11 bg-surface-subtle text-text-muted border border-border px-1.5 py-0.5 rounded">
                          Admin override
                        </span>
                      )}
                    </div>
                    <span className="text-text-muted tabular-nums">
                      Used {formatMoney(monthlyBand.used)} of {formatMoney(monthlyBand.max)} ({formatMoney(monthlyBand.remaining)} remaining
                      {monthlyBand.self_max && monthlyBand.ceiling_max
                        ? ` · Ceiling ${formatMoney(monthlyBand.ceiling_max)}`
                        : ''})
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-neutral-bg rounded-full overflow-hidden">
                    <div className="h-full bg-primary transition-all duration-150" style={{ width: `${monthlyPct}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Filter Bar */}
      <FilterBar onReset={handleResetFilters}>
        <div className="flex items-center gap-2">
          <Input
            label="From date"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => {
              const nextFrom = e.target.value;
              setFrom(nextFrom);
              if (to && nextFrom && nextFrom > to) {
                setTo('');
              }
              setPage(1);
            }}
            className="w-36"
          />
          <Input
            label="To date"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => {
              const nextTo = e.target.value;
              if (from && nextTo && nextTo < from) {
                setFrom('');
              }
              setTo(nextTo);
              setPage(1);
            }}
            className="w-36"
          />
        </div>
      </FilterBar>

      {/* Statement Table */}
      {statementError ? (
        <ErrorState
          error={statementError}
          title="Could not load statement entries"
          onRetry={reloadStatement}
        />
      ) : (
        <DataTable
          columns={columns}
          data={statement?.items || []}
          keyField="entry_id"
          pagination={statement}
          onPageChange={(newPage) => setPage(newPage)}
          emptyMessage="No statement entries found for the selected period."
        />
      )}

      {/* Personal Self-Limits Modal */}
      <Modal
        isOpen={selfModalOpen}
        onClose={() => setSelfModalOpen(false)}
        title={`Personal limits: ${wallet?.label || wallet?.wallet_no}`}
      >
        <form onSubmit={handleSaveSelfLimits} className="space-y-4">
          <p className="text-13 text-text-muted">
            Set stricter personal spending limits below your account or admin ceiling. Leave a field blank to inherit the ceiling.
          </p>

          {[
            {
              key: 'PER_TXN',
              label: 'Per-transaction cap (BDT)',
              value: selfPerTxn,
              setValue: setSelfPerTxn,
              band: perTxnBand,
            },
            {
              key: 'DAILY',
              label: 'Daily cap (BDT)',
              value: selfDaily,
              setValue: setSelfDaily,
              band: dailyBand,
            },
            {
              key: 'MONTHLY',
              label: 'Monthly cap (BDT)',
              value: selfMonthly,
              setValue: setSelfMonthly,
              band: monthlyBand,
            },
          ].map((field) => {
            if (!field.band) return null;
            const ceiling = field.band.ceiling_max ?? field.band.max;
            return (
              <div key={field.key} className="space-y-1">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label={field.label}
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={ceiling}
                      placeholder={`No personal cap (ceiling ${ceiling})`}
                      value={field.value}
                      onChange={(e) => field.setValue(e.target.value)}
                    />
                  </div>
                  {field.band.self_max && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      loading={clearingType === field.key}
                      onClick={() => handleClearSingleSelfLimit(field.key)}
                    >
                      Reset
                    </Button>
                  )}
                </div>
                <p className="text-11 text-text-muted tabular-nums">
                  Ceiling: {formatMoney(ceiling)}
                  {field.band.self_max
                    ? ` · Active personal cap: ${formatMoney(field.band.self_max)}`
                    : ''}
                </p>
              </div>
            );
          })}

          {selfError && (
            <div className="p-3 rounded-[6px] bg-danger-bg border border-danger-border text-13 text-danger">
              {selfError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSelfModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={savingSelf}
              loadingText="Saving..."
            >
              Save personal limits
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
