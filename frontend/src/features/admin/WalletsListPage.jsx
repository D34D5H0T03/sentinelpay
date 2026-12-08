import React, { useState } from 'react';
import { ShieldAlert, ShieldCheck, XCircle, Sliders, Trash2 } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Button from '../../components/ui/Button';
import MoneyText from '../../components/ui/MoneyText';
import StatusBadge from '../../components/ui/StatusBadge';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import * as adminApi from '../../api/admin';
import { formatDate, formatMoney, getDhakaToday, addDaysToDateString } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import { isValidAmount } from '../../lib/validators';
import { compareMoney } from '../../lib/money';
import { LIMIT_TYPES, LIMIT_TYPE_LABELS } from '../../lib/constants';

export default function WalletsListPage() {
  const { showToast } = useToast();

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');

  // Status Change Dialog
  const [statusTarget, setStatusTarget] = useState(null); // { wallet, nextStatus }
  const [statusUpdating, setStatusUpdating] = useState(false);

  // Limits Dialog
  const [limitsWallet, setLimitsWallet] = useState(null);
  const [limitsList, setLimitsList] = useState([]);
  const [limitsLoading, setLimitsLoading] = useState(false);

  // Add Limit Form
  const [newLimitType, setNewLimitType] = useState('PER_TXN');
  const [newLimitAmount, setNewLimitAmount] = useState('');
  const [newLimitFrom, setNewLimitFrom] = useState(getDhakaToday());
  const [newLimitTo, setNewLimitTo] = useState('');
  const [addingLimit, setAddingLimit] = useState(false);

  // End Limit inline prompt
  const [endTarget, setEndTarget] = useState(null); // { limit_type, effective_from, effective_to }
  const [endingLimit, setEndingLimit] = useState(false);

  // Delete Future Limit inline prompt
  const [deleteTarget, setDeleteTarget] = useState(null); // { limit_type, effective_from }
  const [deletingLimit, setDeletingLimit] = useState(false);

  // Global KYC Tier Limits Dialog
  const [editTier, setEditTier] = useState(null); // 'VERIFIED' | 'UNVERIFIED' | 'REJECTED'
  const [tierPerTxn, setTierPerTxn] = useState('');
  const [tierDaily, setTierDaily] = useState('');
  const [tierMonthly, setTierMonthly] = useState('');
  const [savingTier, setSavingTier] = useState(false);
  const [tierError, setTierError] = useState('');

  const {
    data: globalLimits,
    loading: globalLimitsLoading,
    reload: reloadGlobalLimits,
  } = useAsync(() => adminApi.getGlobalLimits());

  const {
    data: walletsData,
    loading,
    error,
    reload,
  } = useAsync(
    () =>
      adminApi.listWallets({
        status: status || undefined,
        search: search || undefined,
        page,
        pageSize: 10,
      }),
    [page, status, search]
  );

  const handleOpenLimits = async (wallet) => {
    setLimitsWallet(wallet);
    setLimitsLoading(true);
    setNewLimitAmount('');
    setNewLimitFrom(getDhakaToday());
    setNewLimitTo('');
    setEndTarget(null);
    setDeleteTarget(null);
    try {
      const data = await adminApi.listLimits(wallet.wallet_id);
      setLimitsList(data);
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setLimitsLoading(false);
    }
  };

  const handleAddLimit = async (e) => {
    e.preventDefault();
    if (!limitsWallet) return;
    const cleanAmt = newLimitAmount.trim();
    if (!isValidAmount(cleanAmt)) {
      showToast('Enter a valid limit amount greater than zero.', 'error');
      return;
    }
    if (!newLimitFrom) {
      showToast('Effective from date is required.', 'error');
      return;
    }
    if (newLimitTo && newLimitTo <= newLimitFrom) {
      showToast('Effective to date must be strictly after effective from date.', 'error');
      return;
    }
    setAddingLimit(true);
    try {
      await adminApi.addLimit(limitsWallet.wallet_id, {
        limit_type: newLimitType,
        max_amount: cleanAmt,
        effective_from: newLimitFrom,
        effective_to: newLimitTo || undefined,
      });
      showToast('Limit added successfully.', 'success');
      const updated = await adminApi.listLimits(limitsWallet.wallet_id);
      setLimitsList(updated);
      setNewLimitAmount('');
      setNewLimitTo('');
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setAddingLimit(false);
    }
  };

  const handleStartEndLimit = (limit) => {
    const dhakaToday = getDhakaToday();
    const minEnd = addDaysToDateString(limit.effective_from, 1);
    const defaultEnd = limit.effective_from < dhakaToday ? dhakaToday : minEnd;
    setDeleteTarget(null);
    setEndTarget({
      limit_type: limit.limit_type,
      effective_from: limit.effective_from,
      effective_to: defaultEnd,
      min_end: minEnd,
    });
  };

  const handleConfirmDeleteLimit = async () => {
    if (!limitsWallet || !deleteTarget) return;
    setDeletingLimit(true);
    try {
      await adminApi.deleteLimit(
        limitsWallet.wallet_id,
        deleteTarget.limit_type,
        deleteTarget.effective_from
      );
      showToast('Scheduled future limit deleted.', 'success');
      setDeleteTarget(null);
      const updated = await adminApi.listLimits(limitsWallet.wallet_id);
      setLimitsList(updated);
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setDeletingLimit(false);
    }
  };

  const handleConfirmEndLimit = async () => {
    if (!limitsWallet || !endTarget) return;
    if (endTarget.effective_to <= endTarget.effective_from) {
      showToast('End date must be strictly after effective from date.', 'error');
      return;
    }
    setEndingLimit(true);
    try {
      await adminApi.endLimit(
        limitsWallet.wallet_id,
        endTarget.limit_type,
        endTarget.effective_from,
        endTarget.effective_to
      );
      showToast('Limit ended.', 'info');
      setEndTarget(null);
      const updated = await adminApi.listLimits(limitsWallet.wallet_id);
      setLimitsList(updated);
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setEndingLimit(false);
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusTarget) return;
    setStatusUpdating(true);
    try {
      await adminApi.setWalletStatus(statusTarget.wallet.wallet_id, statusTarget.nextStatus);
      showToast(`Wallet status updated to ${statusTarget.nextStatus}.`, 'success');
      setStatusTarget(null);
      reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleResetFilters = () => {
    setStatus('');
    setSearch('');
    setPage(1);
  };

  const columns = [
    {
      key: 'wallet_no',
      header: 'Wallet number',
      render: (r) => (
        <div>
          <span className="font-mono text-12 font-medium text-text block">{r.wallet_no}</span>
          <span className="text-12 text-text-muted">{r.label}</span>
        </div>
      ),
    },
    {
      key: 'holder',
      header: 'Account holder',
      render: (r) => (
        <div>
          <span className="text-14 font-medium text-text block">{r.holder_name}</span>
          <span className="text-12 text-text-muted font-mono">{r.holder_phone}</span>
        </div>
      ),
    },
    {
      key: 'wallet_type',
      header: 'Type',
      render: (r) => <span className="text-12 text-text-muted">{r.wallet_type}</span>,
    },
    {
      key: 'balance',
      header: 'Derived balance',
      align: 'right',
      render: (r) => <MoneyText amount={r.balance} size="15" weight="semibold" />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleOpenLimits(r)}
            title="Configure limits"
          >
            <Sliders size={14} />
            <span className="hidden sm:inline">Limits</span>
          </Button>

          {r.status === 'ACTIVE' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setStatusTarget({ wallet: r, nextStatus: 'FROZEN' })}
              className="text-danger hover:text-danger"
              title="Freeze wallet"
            >
              <ShieldAlert size={14} />
              <span>Freeze</span>
            </Button>
          )}

          {r.status === 'FROZEN' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setStatusTarget({ wallet: r, nextStatus: 'ACTIVE' })}
              className="text-success hover:text-success"
              title="Unfreeze wallet"
            >
              <ShieldCheck size={14} />
              <span>Unfreeze</span>
            </Button>
          )}

          {r.status !== 'CLOSED' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setStatusTarget({ wallet: r, nextStatus: 'CLOSED' })}
              title="Close wallet"
            >
              <XCircle size={14} />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const handleOpenEditTier = (tierKey) => {
    const current = globalLimits?.[tierKey];
    setEditTier(tierKey);
    setTierPerTxn(current?.per_txn || '');
    setTierDaily(current?.daily || '');
    setTierMonthly(current?.monthly || '');
    setTierError('');
  };

  const handleSaveGlobalTier = async (e) => {
    e.preventDefault();
    if (!editTier || savingTier) return;
    const perTxn = tierPerTxn.trim();
    const daily = tierDaily.trim();
    const monthly = tierMonthly.trim();

    if (!isValidAmount(perTxn) || !isValidAmount(daily) || !isValidAmount(monthly)) {
      setTierError('All limits must be valid positive amounts.');
      return;
    }
    if (compareMoney(perTxn, daily) > 0 || compareMoney(daily, monthly) > 0) {
      setTierError('Limits must satisfy per-transaction <= daily <= monthly.');
      return;
    }

    setSavingTier(true);
    setTierError('');
    try {
      await adminApi.updateGlobalLimits(editTier, {
        per_txn: perTxn,
        daily,
        monthly,
      });
      showToast(`Updated global limits for ${editTier} tier.`, 'success');
      setEditTier(null);
      await reloadGlobalLimits();
    } catch (err) {
      setTierError(getErrorMessage(err));
    } finally {
      setSavingTier(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Wallets directory"
        subtitle="Customer and agent float wallets, global KYC tier ceilings, limit rules, and freeze status"
      />

      <Card
        title="Global KYC tier wallet limits"
        subtitle="Default ceilings for all personal wallets without a per-wallet admin override"
      >
        {globalLimitsLoading && !globalLimits ? (
          <Skeleton variant="table" rows={3} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-14 border-collapse">
              <thead className="bg-surface-subtle border-b border-border text-12 font-medium text-text-muted">
                <tr>
                  <th className="px-4 py-2.5">KYC tier</th>
                  <th className="px-4 py-2.5 text-right">Per-transaction</th>
                  <th className="px-4 py-2.5 text-right">Daily</th>
                  <th className="px-4 py-2.5 text-right">Monthly</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(['VERIFIED', 'UNVERIFIED', 'REJECTED']).map((tierKey) => {
                  const tier = globalLimits?.[tierKey];
                  return (
                    <tr key={tierKey} className="bg-surface">
                      <td className="px-4 py-3">
                        <StatusBadge status={tierKey} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {tier ? formatMoney(tier.per_txn) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {tier ? formatMoney(tier.daily) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {tier ? formatMoney(tier.monthly) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => handleOpenEditTier(tierKey)}
                        >
                          Edit tier
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <FilterBar onReset={handleResetFilters}>
        <Input
          placeholder="Search by wallet number, holder or label..."
          value={search}
          maxLength={60}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-64 sm:w-80"
        />

        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-32"
        >
          <option value="">All statuses</option>
          <option value="ACTIVE">ACTIVE</option>
          <option value="FROZEN">FROZEN</option>
          <option value="CLOSED">CLOSED</option>
        </Select>
      </FilterBar>

      {loading && !walletsData ? (
        <Skeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load wallets"
          onRetry={reload}
        />
      ) : (
        <DataTable
          columns={columns}
          data={walletsData?.items || []}
          keyField="wallet_id"
          pagination={walletsData}
          onPageChange={(newPage) => setPage(newPage)}
          emptyMessage="No wallets found matching filters."
        />
      )}

      {/* Limits Dialog */}
      <Modal
        isOpen={Boolean(limitsWallet)}
        onClose={() => setLimitsWallet(null)}
        title={`Wallet limits: ${limitsWallet?.wallet_no}`}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          <p className="text-14 text-text-muted">
            Configure transaction amount ceilings for wallet {limitsWallet?.wallet_no} ({limitsWallet?.label}).
          </p>

          {/* Limits Table */}
          {limitsLoading ? (
            <Skeleton variant="table" rows={3} />
          ) : (
            <div className="border border-border rounded-[6px] overflow-hidden">
              <table className="w-full text-left text-14 border-collapse">
                <thead className="bg-surface-subtle border-b border-border text-12 font-medium text-text-muted">
                  <tr>
                    <th className="px-3.5 py-2">Limit type</th>
                    <th className="px-3.5 py-2 text-right">Max amount</th>
                    <th className="px-3.5 py-2">Effective from</th>
                    <th className="px-3.5 py-2">Effective to</th>
                    <th className="px-3.5 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {limitsList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3.5 py-4 text-center text-text-muted text-12">
                        No active limit records.
                      </td>
                    </tr>
                  ) : (
                    limitsList.map((limit, idx) => (
                      <tr key={idx} className="hover:bg-surface-subtle">
                        <td className="px-3.5 py-2 font-medium text-text">
                          {LIMIT_TYPE_LABELS[limit.limit_type] || limit.limit_type}
                        </td>
                        <td className="px-3.5 py-2 text-right tabular-nums font-semibold text-text">
                          {formatMoney(limit.max_amount)}
                        </td>
                        <td className="px-3.5 py-2 text-12 text-text-muted">{limit.effective_from}</td>
                        <td className="px-3.5 py-2 text-12 text-text-muted">
                          {limit.effective_to || 'Indefinite'}
                        </td>
                        <td className="px-3.5 py-2 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {!limit.effective_to ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleStartEndLimit(limit)}
                                className="text-danger"
                              >
                                End limit
                              </Button>
                            ) : (
                              <span className="text-12 text-text-muted">Ended</span>
                            )}
                            {limit.effective_from > getDhakaToday() && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setEndTarget(null);
                                  setDeleteTarget({
                                    limit_type: limit.limit_type,
                                    effective_from: limit.effective_from,
                                  });
                                }}
                                className="text-danger"
                                title="Delete scheduled future limit"
                              >
                                <Trash2 size={14} />
                                <span>Delete</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* End Limit Date Picker */}
          {endTarget && (
            <div className="p-3.5 bg-danger-bg/40 border border-danger/30 rounded-[6px] space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-14 font-semibold text-text">
                  End {LIMIT_TYPE_LABELS[endTarget.limit_type] || endTarget.limit_type} limit (started {endTarget.effective_from})
                </h4>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <Input
                  label="Effective end date"
                  type="date"
                  value={endTarget.effective_to}
                  min={endTarget.min_end}
                  onChange={(e) =>
                    setEndTarget((prev) => ({ ...prev, effective_to: e.target.value }))
                  }
                  className="sm:w-48"
                  required
                />
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setEndTarget(null)}
                    disabled={endingLimit}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={handleConfirmEndLimit}
                    loading={endingLimit}
                    loadingText="Ending..."
                  >
                    Confirm end date
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Delete Future Limit Prompt */}
          {deleteTarget && (
            <div className="p-3.5 bg-danger-bg/40 border border-danger/30 rounded-[6px] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-14 text-text">
                Delete scheduled{' '}
                <span className="font-semibold">
                  {LIMIT_TYPE_LABELS[deleteTarget.limit_type] || deleteTarget.limit_type}
                </span>{' '}
                limit starting <span className="font-mono">{deleteTarget.effective_from}</span>?
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deletingLimit}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={handleConfirmDeleteLimit}
                  loading={deletingLimit}
                  loadingText="Deleting..."
                >
                  Confirm delete
                </Button>
              </div>
            </div>
          )}

          {/* Add Limit Form */}
          <form onSubmit={handleAddLimit} className="p-3.5 bg-surface-subtle border border-border rounded-[6px] space-y-3">
            <h4 className="text-14 font-semibold text-text">Add / override limit</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Limit type"
                value={newLimitType}
                onChange={(e) => setNewLimitType(e.target.value)}
                required
              >
                {Object.entries(LIMIT_TYPES).map(([k, v]) => (
                  <option key={k} value={v}>
                    {LIMIT_TYPE_LABELS[v] || v}
                  </option>
                ))}
              </Select>

              <Input
                label="Max amount"
                prefix="৳"
                value={newLimitAmount}
                onChange={(e) => setNewLimitAmount(e.target.value)}
                placeholder="25000.00"
                required
              />

              <Input
                label="Effective from date"
                type="date"
                value={newLimitFrom}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setNewLimitFrom(nextFrom);
                  if (newLimitTo && nextFrom && newLimitTo <= nextFrom) {
                    setNewLimitTo('');
                  }
                }}
                required
              />

              <Input
                label="Effective to date (optional)"
                type="date"
                value={newLimitTo}
                min={newLimitFrom ? addDaysToDateString(newLimitFrom, 1) : undefined}
                onChange={(e) => setNewLimitTo(e.target.value)}
              />
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={addingLimit}
                loadingText="Adding..."
              >
                Save new limit
              </Button>
            </div>
          </form>

          <div className="flex justify-end">
            <Button variant="secondary" onClick={() => setLimitsWallet(null)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* Freeze / Unfreeze / Close Confirm Dialog */}
      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        onConfirm={handleConfirmStatusChange}
        title={`Confirm wallet status change to ${statusTarget?.nextStatus}`}
        message={`Are you sure you want to change the status of wallet ${statusTarget?.wallet?.wallet_no} to ${statusTarget?.nextStatus}?`}
        tone={statusTarget?.nextStatus === 'FROZEN' ? 'danger' : 'primary'}
        confirmText={`Set to ${statusTarget?.nextStatus}`}
        loading={statusUpdating}
      />

      {/* Edit Global KYC Tier Limits Modal */}
      <Modal
        isOpen={Boolean(editTier)}
        onClose={() => setEditTier(null)}
        title={`Edit global limits: ${editTier}`}
      >
        <form onSubmit={handleSaveGlobalTier} className="space-y-4">
          <p className="text-13 text-text-muted">
            Applies to all personal customer wallets in the <span className="font-medium text-text">{editTier}</span> KYC tier unless a wallet-specific admin override is active.
          </p>

          <Input
            label="Per-transaction limit (BDT)"
            type="number"
            step="0.01"
            min="0.01"
            value={tierPerTxn}
            onChange={(e) => setTierPerTxn(e.target.value)}
            required
          />

          <Input
            label="Daily limit (BDT)"
            type="number"
            step="0.01"
            min="0.01"
            value={tierDaily}
            onChange={(e) => setTierDaily(e.target.value)}
            required
          />

          <Input
            label="Monthly limit (BDT)"
            type="number"
            step="0.01"
            min="0.01"
            value={tierMonthly}
            onChange={(e) => setTierMonthly(e.target.value)}
            required
          />

          {tierError && (
            <div className="p-3 rounded-[6px] bg-danger-bg border border-danger-border text-13 text-danger">
              {tierError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditTier(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={savingTier}
              loadingText="Saving..."
            >
              Save tier limits
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
