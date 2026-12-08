import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, LifeBuoy, XCircle } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Select from '../../components/ui/Select';
import Input from '../../components/ui/Input';
import Textarea from '../../components/ui/Textarea';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../auth/AuthContext';
import * as supportApi from '../../api/support';
import * as walletsApi from '../../api/wallets';
import * as txApi from '../../api/transactions';
import { formatDate, formatMoney } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import { isValidAmount } from '../../lib/validators';
import {
  LIMIT_TYPES,
  LIMIT_TYPE_LABELS,
  SUPPORT_REQUEST_TYPES,
  SUPPORT_REQUEST_TYPE_LABELS,
} from '../../lib/constants';

export default function SupportRequestsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [requestTypeFilter, setRequestTypeFilter] = useState('');

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [formType, setFormType] = useState(SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL);
  const [formWalletId, setFormWalletId] = useState('');
  const [formTransactionId, setFormTransactionId] = useState('');
  const [formLimitType, setFormLimitType] = useState(LIMIT_TYPES.DAILY);
  const [formRequestedAmount, setFormRequestedAmount] = useState('');
  const [formReason, setFormReason] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Cancel dialog
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  const {
    data: requestsData,
    loading,
    error,
    reload,
  } = useAsync(
    () =>
      supportApi.listMyRequests({
        status: status || undefined,
        requestType: requestTypeFilter || undefined,
        page,
        pageSize: 10,
      }),
    [page, status, requestTypeFilter]
  );

  const { data: wallets } = useAsync(() => walletsApi.listWallets());
  const { data: txData } = useAsync(() => txApi.list({ page: 1, pageSize: 25 }));

  // Support deep-links from Receipt / Wallet Statement / My Wallets
  useEffect(() => {
    const paramType = searchParams.get('type');
    if (!paramType || !SUPPORT_REQUEST_TYPES[paramType]) return;

    setFormType(paramType);
    setFormWalletId(searchParams.get('walletId') || '');
    setFormTransactionId(searchParams.get('transactionId') || '');
    setFormLimitType(searchParams.get('limitType') || LIMIT_TYPES.DAILY);
    setFormRequestedAmount('');
    setFormReason('');
    setCreateError('');
    setCreateOpen(true);

    // Consume deep-link params so closing modal doesn't re-open it
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleOpenCreateModal = () => {
    setFormType(SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL);
    setFormWalletId(wallets?.[0] ? String(wallets[0].wallet_id) : '');
    setFormTransactionId('');
    setFormLimitType(LIMIT_TYPES.DAILY);
    setFormRequestedAmount('');
    setFormReason('');
    setCreateError('');
    setCreateOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (creating) return;

    const cleanReason = formReason.trim();
    if (cleanReason.length < 5) {
      setCreateError('Please enter a reason of at least 5 characters.');
      return;
    }

    const payload = {
      requestType: formType,
      reason: cleanReason,
    };

    if (formType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL) {
      if (!formTransactionId) {
        setCreateError('Select or enter a transaction ID.');
        return;
      }
      payload.transactionId = Number(formTransactionId);
    } else if (formType === SUPPORT_REQUEST_TYPES.FRAUD_CHECK) {
      if (!formTransactionId && !formWalletId) {
        setCreateError('Select a transaction and/or wallet for fraud review.');
        return;
      }
      if (formTransactionId) payload.transactionId = Number(formTransactionId);
      if (formWalletId) payload.walletId = Number(formWalletId);
    } else if (formType === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE) {
      if (!formWalletId) {
        setCreateError('Select a wallet.');
        return;
      }
      const amt = formRequestedAmount.trim();
      if (!isValidAmount(amt)) {
        setCreateError('Enter a valid positive requested limit amount.');
        return;
      }
      payload.walletId = Number(formWalletId);
      payload.limitType = formLimitType;
      payload.requestedAmount = amt;
    } else if (formType === SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE) {
      if (!formWalletId) {
        setCreateError('Select the frozen wallet.');
        return;
      }
      payload.walletId = Number(formWalletId);
    }

    setCreating(true);
    setCreateError('');
    try {
      const created = await supportApi.createRequest(payload);
      showToast(`Support request ${created.request_no} submitted.`, 'success');
      setCreateOpen(false);
      await reload();
    } catch (err) {
      setCreateError(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      await supportApi.cancelRequest(cancelTarget.request_id);
      showToast(`Request ${cancelTarget.request_no} cancelled.`, 'success');
      setCancelTarget(null);
      await reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setCancelling(false);
    }
  };

  const recentCompletedTxns = (txData?.items || []).filter(
    (t) =>
      t.status === 'COMPLETED' &&
      ['SEND_MONEY', 'CASH_OUT', 'SELF_TRANSFER'].includes(t.type_code)
  );
  const frozenWallets = (wallets || []).filter((w) => w.status === 'FROZEN');

  const columns = [
    {
      key: 'request_no',
      header: 'Request #',
      render: (r) => (
        <div>
          <span className="font-mono text-12 font-medium text-text block">
            {r.request_no}
          </span>
          <span className="text-11 text-text-muted">{formatDate(r.created_at)}</span>
        </div>
      ),
    },
    {
      key: 'request_type',
      header: 'Type',
      render: (r) => (
        <span className="font-medium text-text">
          {SUPPORT_REQUEST_TYPE_LABELS[r.request_type] || r.request_type}
        </span>
      ),
    },
    {
      key: 'target',
      header: 'Target',
      render: (r) => (
        <div className="text-12 space-y-0.5">
          {r.transaction_id && (
            <div>
              <Link
                to={`/transactions/${r.transaction_id}`}
                className="font-mono text-primary hover:underline"
              >
                {r.transaction_ref || `TXN #${r.transaction_id}`}
              </Link>
              {r.transaction_amount && (
                <span className="text-text-muted ml-1">
                  ({formatMoney(r.transaction_amount)})
                </span>
              )}
            </div>
          )}
          {r.wallet_id && (
            <div>
              <Link
                to={`/wallets/${r.wallet_id}`}
                className="font-mono text-primary hover:underline"
              >
                {r.wallet_no || `Wallet #${r.wallet_id}`}
              </Link>
              {r.limit_type && r.requested_amount && (
                <span className="text-text-muted ml-1">
                  → {LIMIT_TYPE_LABELS[r.limit_type] || r.limit_type}{' '}
                  {formatMoney(r.requested_amount)}
                </span>
              )}
            </div>
          )}
          {r.request_type === SUPPORT_REQUEST_TYPES.KYC_REVIEW && (
            <span className="text-text-muted">Account KYC review</span>
          )}
        </div>
      ),
    },
    {
      key: 'reason',
      header: 'Reason & resolution',
      render: (r) => (
        <div className="max-w-xs space-y-1">
          <p className="text-13 text-text line-clamp-2">{r.reason}</p>
          {r.resolution_note && (
            <p className="text-12 text-text-muted bg-surface-subtle px-2 py-1 rounded border border-border">
              Resolution: {r.resolution_note}
            </p>
          )}
          {r.linked_reversal_txn_id && (
            <Link
              to={`/transactions/${r.linked_reversal_txn_id}`}
              className="text-11 text-primary hover:underline block"
            >
              Reversal: {r.linked_reversal_ref || `#${r.linked_reversal_txn_id}`}
            </Link>
          )}
          {r.linked_case_no && (
            <span className="text-11 text-text-muted block">
              Case opened: {r.linked_case_no}
            </span>
          )}
        </div>
      ),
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
      render: (r) =>
        r.status === 'OPEN' ? (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setCancelTarget(r)}
            className="text-danger hover:bg-danger-bg"
          >
            <XCircle size={13} className="mr-1" />
            Cancel
          </Button>
        ) : (
          <span className="text-12 text-text-muted">
            {r.resolved_at ? formatDate(r.resolved_at) : '—'}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Support requests"
        subtitle="Submit structured requests for transaction reversals, fraud checks, KYC review, higher limits, or wallet unfreezing"
        action={
          <Button variant="primary" onClick={handleOpenCreateModal}>
            <Plus size={16} />
            <span>New request</span>
          </Button>
        }
      />

      <FilterBar
        onReset={() => {
          setStatus('');
          setRequestTypeFilter('');
          setPage(1);
        }}
      >
        <Select
          value={requestTypeFilter}
          onChange={(e) => {
            setRequestTypeFilter(e.target.value);
            setPage(1);
          }}
          className="w-48"
        >
          <option value="">All request types</option>
          {Object.values(SUPPORT_REQUEST_TYPES).map((t) => (
            <option key={t} value={t}>
              {SUPPORT_REQUEST_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>

        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-36"
        >
          <option value="">All statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="CANCELLED">CANCELLED</option>
        </Select>
      </FilterBar>

      {loading && !requestsData ? (
        <Skeleton variant="table" rows={5} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load support requests"
          onRetry={reload}
        />
      ) : (
        <Card padding={false}>
          <DataTable
            columns={columns}
            data={requestsData?.items || []}
            keyField="request_id"
            pagination={requestsData}
            onPageChange={setPage}
            emptyMessage="You have not submitted any support requests yet."
          />
        </Card>
      )}

      {/* New Support Request Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New support request"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Select
            label="Request type"
            value={formType}
            onChange={(e) => {
              const next = e.target.value;
              setFormType(next);
              setCreateError('');
              if (
                next === SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE &&
                frozenWallets.length > 0
              ) {
                setFormWalletId(String(frozenWallets[0].wallet_id));
              }
            }}
          >
            {Object.values(SUPPORT_REQUEST_TYPES).map((t) => (
              <option key={t} value={t}>
                {SUPPORT_REQUEST_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>

          {(formType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL ||
            formType === SUPPORT_REQUEST_TYPES.FRAUD_CHECK) && (
            <div className="space-y-2">
              <Select
                label={
                  formType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL
                    ? 'Transaction'
                    : 'Transaction (optional if selecting wallet)'
                }
                value={formTransactionId}
                onChange={(e) => setFormTransactionId(e.target.value)}
              >
                <option value="">
                  {formTransactionId &&
                  !recentCompletedTxns.some(
                    (t) => String(t.transaction_id) === String(formTransactionId)
                  )
                    ? `Selected transaction #${formTransactionId}`
                    : 'Select a recent transaction...'}
                </option>
                {(formType === SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL
                  ? recentCompletedTxns
                  : txData?.items || []
                ).map((t) => (
                  <option key={t.transaction_id} value={t.transaction_id}>
                    {t.reference_no} — {formatMoney(t.amount)} ({t.type_code})
                  </option>
                ))}
              </Select>
              <Input
                label="Or enter transaction ID directly"
                type="number"
                min="1"
                placeholder="e.g. 42"
                value={formTransactionId}
                onChange={(e) => setFormTransactionId(e.target.value)}
              />
            </div>
          )}

          {(formType === SUPPORT_REQUEST_TYPES.FRAUD_CHECK ||
            formType === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE ||
            formType === SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE) && (
            <Select
              label={
                formType === SUPPORT_REQUEST_TYPES.FRAUD_CHECK
                  ? 'Wallet (optional if selecting transaction)'
                  : 'Wallet'
              }
              value={formWalletId}
              onChange={(e) => setFormWalletId(e.target.value)}
              required={formType !== SUPPORT_REQUEST_TYPES.FRAUD_CHECK}
            >
              <option value="">Select a wallet...</option>
              {(formType === SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE
                ? frozenWallets
                : wallets || []
              ).map((w) => (
                <option key={w.wallet_id} value={w.wallet_id}>
                  {w.label} ({w.wallet_no}) — {w.status}
                </option>
              ))}
            </Select>
          )}

          {formType === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Limit band"
                value={formLimitType}
                onChange={(e) => setFormLimitType(e.target.value)}
              >
                {Object.values(LIMIT_TYPES).map((lt) => (
                  <option key={lt} value={lt}>
                    {LIMIT_TYPE_LABELS[lt]}
                  </option>
                ))}
              </Select>
              <Input
                label="Requested max (BDT)"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="e.g. 50000.00"
                value={formRequestedAmount}
                onChange={(e) => setFormRequestedAmount(e.target.value)}
                required
              />
            </div>
          )}

          {formType === SUPPORT_REQUEST_TYPES.KYC_REVIEW && (
            <div className="p-3 rounded-[6px] bg-surface-subtle border border-border text-12 text-text-muted flex items-start gap-2">
              <LifeBuoy size={16} className="text-primary shrink-0 mt-0.5" />
              <span>
                Current account KYC status:{' '}
                <strong className="text-text">{user?.kyc_status || 'UNVERIFIED'}</strong>.
                Provide your verification notes or NID reference below for admin review.
              </span>
            </div>
          )}

          <Textarea
            label="Details / reason"
            rows={3}
            maxLength={500}
            placeholder="Describe why you are submitting this request (min 5 characters)..."
            value={formReason}
            onChange={(e) => setFormReason(e.target.value)}
            required
          />

          {createError && (
            <div className="p-3 rounded-[6px] bg-danger-bg border border-danger-border text-13 text-danger">
              {createError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={creating}
              loadingText="Submitting..."
            >
              Submit request
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={handleConfirmCancel}
        title={`Cancel request ${cancelTarget?.request_no}?`}
        message="This will withdraw your open request from the support queue."
        tone="danger"
        confirmText="Cancel request"
        loading={cancelling}
      />
    </div>
  );
}
