import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Textarea from '../../components/ui/Textarea';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import Modal from '../../components/ui/Modal';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../auth/AuthContext';
import * as supportApi from '../../api/support';
import { formatDate, formatMoney, getDhakaToday, addDaysToDateString } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import {
  LIMIT_TYPE_LABELS,
  SUPPORT_REQUEST_TYPES,
  SUPPORT_REQUEST_TYPE_LABELS,
} from '../../lib/constants';

export default function SupportQueuePage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = Boolean(user?.roles?.includes('ADMIN'));

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('OPEN');
  const [requestType, setRequestType] = useState('');
  const [search, setSearch] = useState('');

  // Review modal state
  const [reviewTarget, setReviewTarget] = useState(null);
  const [decision, setDecision] = useState('APPROVED');
  const [resolutionNote, setResolutionNote] = useState('');
  const [executeAction, setExecuteAction] = useState(true);
  const [effectiveTo, setEffectiveTo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const {
    data: queueData,
    loading,
    error,
    reload,
  } = useAsync(
    () =>
      supportApi.listQueue({
        status: status || undefined,
        requestType: isAdmin ? requestType || undefined : SUPPORT_REQUEST_TYPES.FRAUD_CHECK,
        search: search || undefined,
        page,
        pageSize: 10,
      }),
    [page, status, requestType, search, isAdmin]
  );

  const handleOpenReview = (row, defaultDecision = 'APPROVED') => {
    setReviewTarget(row);
    setDecision(defaultDecision);
    setResolutionNote('');
    setExecuteAction(true);
    setEffectiveTo('');
    setReviewError('');
  };

  const handleResolve = async (e) => {
    e.preventDefault();
    if (!reviewTarget || submitting) return;

    const cleanNote = resolutionNote.trim();
    if (cleanNote.length < 5) {
      setReviewError('Resolution note must be at least 5 characters.');
      return;
    }

    setSubmitting(true);
    setReviewError('');
    try {
      await supportApi.resolveRequest(reviewTarget.request_id, {
        decision,
        resolutionNote: cleanNote,
        executeAction,
        effectiveTo:
          decision === 'APPROVED' &&
          executeAction &&
          reviewTarget.request_type === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE &&
          effectiveTo
            ? effectiveTo
            : undefined,
      });
      showToast(
        `${reviewTarget.request_no} marked ${decision}.`,
        'success'
      );
      setReviewTarget(null);
      await reload();
    } catch (err) {
      setReviewError(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const approvalEffectLabel = (req) => {
    if (!req) return '';
    switch (req.request_type) {
      case SUPPORT_REQUEST_TYPES.TRANSACTION_REVERSAL:
        return 'Reverse the linked transaction immediately via sp_reverse_transaction';
      case SUPPORT_REQUEST_TYPES.FRAUD_CHECK:
        return 'Open an investigation fraud case linked to this request';
      case SUPPORT_REQUEST_TYPES.KYC_REVIEW:
        return 'Set customer KYC status to VERIFIED';
      case SUPPORT_REQUEST_TYPES.LIMIT_INCREASE:
        return `Apply ${LIMIT_TYPE_LABELS[req.limit_type] || req.limit_type} override (${formatMoney(req.requested_amount)}) starting today`;
      case SUPPORT_REQUEST_TYPES.WALLET_UNFREEZE:
        return 'Restore frozen wallet status to ACTIVE';
      default:
        return 'Apply linked action';
    }
  };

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
      key: 'requester_name',
      header: 'Customer',
      render: (r) => (
        <div>
          <span className="font-medium text-text block">{r.requester_name || 'Customer'}</span>
          <span className="font-mono text-12 text-text-muted">{r.requester_phone}</span>
        </div>
      ),
    },
    {
      key: 'request_type',
      header: 'Type & target',
      render: (r) => (
        <div className="space-y-0.5 text-12">
          <span className="font-medium text-text block">
            {SUPPORT_REQUEST_TYPE_LABELS[r.request_type] || r.request_type}
          </span>
          {r.transaction_id && (
            <Link
              to={`/transactions/${r.transaction_id}`}
              className="font-mono text-primary hover:underline block"
            >
              {r.transaction_ref || `TXN #${r.transaction_id}`}
              {r.transaction_amount ? ` (${formatMoney(r.transaction_amount)})` : ''}
            </Link>
          )}
          {r.wallet_id && (
            <Link
              to={`/wallets/${r.wallet_id}`}
              className="font-mono text-primary hover:underline block"
            >
              {r.wallet_no || `Wallet #${r.wallet_id}`}
              {r.limit_type && r.requested_amount
                ? ` → ${LIMIT_TYPE_LABELS[r.limit_type]} ${formatMoney(r.requested_amount)}`
                : ''}
            </Link>
          )}
          {r.request_type === SUPPORT_REQUEST_TYPES.KYC_REVIEW && (
            <span className="text-text-muted">KYC tier: {r.holder_kyc_status}</span>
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
            <p className="text-12 text-text-muted">
              {r.reviewer_name ? `${r.reviewer_name}: ` : ''}
              {r.resolution_note}
            </p>
          )}
          {r.linked_case_id && (
            <Link
              to={`/fraud/cases/${r.linked_case_id}`}
              className="text-11 text-primary hover:underline block"
            >
              View case {r.linked_case_no || `#${r.linked_case_id}`}
            </Link>
          )}
          {r.linked_reversal_txn_id && (
            <Link
              to={`/transactions/${r.linked_reversal_txn_id}`}
              className="text-11 text-primary hover:underline block"
            >
              View reversal {r.linked_reversal_ref || `#${r.linked_reversal_txn_id}`}
            </Link>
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
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => handleOpenReview(r, 'APPROVED')}
            >
              <CheckCircle2 size={13} className="mr-1 text-success" />
              Approve
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => handleOpenReview(r, 'REJECTED')}
              className="text-danger hover:bg-danger-bg"
            >
              <XCircle size={13} className="mr-1" />
              Reject
            </Button>
          </div>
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
        title="Customer support queue"
        subtitle={
          isAdmin
            ? 'Review customer reversal, fraud check, KYC, limit increase, and wallet unfreeze requests'
            : 'Review customer fraud check reports and escalate to investigation cases'
        }
      />

      <FilterBar
        onReset={() => {
          setStatus('OPEN');
          setRequestType('');
          setSearch('');
          setPage(1);
        }}
      >
        <Input
          placeholder="Search request #, phone, name, wallet, or TX..."
          value={search}
          maxLength={60}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-64 sm:w-80"
        />

        {isAdmin && (
          <Select
            value={requestType}
            onChange={(e) => {
              setRequestType(e.target.value);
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
        )}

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

      {loading && !queueData ? (
        <Skeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load support queue"
          onRetry={reload}
        />
      ) : (
        <Card padding={false}>
          <DataTable
            columns={columns}
            data={queueData?.items || []}
            keyField="request_id"
            pagination={queueData}
            onPageChange={setPage}
            emptyMessage="No support requests match the current filters."
          />
        </Card>
      )}

      {/* Resolve Support Request Modal */}
      <Modal
        isOpen={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={`Resolve ${reviewTarget?.request_no} (${decision})`}
      >
        <form onSubmit={handleResolve} className="space-y-4">
          <div className="p-3 rounded-[6px] bg-surface-subtle border border-border text-13 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-medium text-text">
                {SUPPORT_REQUEST_TYPE_LABELS[reviewTarget?.request_type] ||
                  reviewTarget?.request_type}
              </span>
              <span className="font-mono text-12 text-text-muted">
                {reviewTarget?.requester_phone}
              </span>
            </div>
            <p className="text-text-muted">{reviewTarget?.reason}</p>
          </div>

          <Select
            label="Decision"
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
          >
            <option value="APPROVED">Approve request</option>
            <option value="REJECTED">Reject request</option>
          </Select>

          {decision === 'APPROVED' && (
            <label className="flex items-start gap-2.5 text-13 text-text cursor-pointer select-none">
              <input
                type="checkbox"
                checked={executeAction}
                onChange={(e) => setExecuteAction(e.target.checked)}
                className="mt-1 rounded border-border"
              />
              <span>{approvalEffectLabel(reviewTarget)}</span>
            </label>
          )}

          {decision === 'APPROVED' &&
            executeAction &&
            reviewTarget?.request_type === SUPPORT_REQUEST_TYPES.LIMIT_INCREASE && (
              <Input
                label="Override effective to date (optional)"
                type="date"
                min={addDaysToDateString(getDhakaToday(), 1)}
                value={effectiveTo}
                onChange={(e) => setEffectiveTo(e.target.value)}
              />
            )}

          <Textarea
            label="Resolution note"
            rows={3}
            maxLength={500}
            placeholder="Explain your decision for audit and customer visibility (min 5 characters)..."
            value={resolutionNote}
            onChange={(e) => setResolutionNote(e.target.value)}
            required
          />

          {reviewError && (
            <div className="p-3 rounded-[6px] bg-danger-bg border border-danger-border text-13 text-danger">
              {reviewError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setReviewTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant={decision === 'REJECTED' ? 'danger' : 'primary'}
              loading={submitting}
              loadingText="Saving..."
            >
              {decision === 'REJECTED' ? 'Reject request' : 'Confirm approval'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
