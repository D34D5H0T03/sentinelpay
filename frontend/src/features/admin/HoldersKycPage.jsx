import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle, ExternalLink } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import * as adminApi from '../../api/admin';
import { formatDate } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import { KYC_STATUSES } from '../../lib/constants';

export default function HoldersKycPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [page, setPage] = useState(1);
  const [kycStatus, setKycStatus] = useState('');
  const [holderType, setHolderType] = useState('');
  const [search, setSearch] = useState('');

  const [kycTarget, setKycTarget] = useState(null);
  const [updatingKyc, setUpdatingKyc] = useState(false);

  const {
    data: holdersData,
    loading,
    error,
    reload,
  } = useAsync(
    () =>
      adminApi.listHolders({
        kycStatus: kycStatus || undefined,
        holderType: holderType || undefined,
        search: search || undefined,
        page,
        pageSize: 10,
      }),
    [page, kycStatus, holderType, search]
  );

  const handleResetFilters = () => {
    setKycStatus('');
    setHolderType('');
    setSearch('');
    setPage(1);
  };

  const handleConfirmKyc = async () => {
    if (!kycTarget) return;
    setUpdatingKyc(true);
    try {
      await adminApi.updateKyc(kycTarget.holder.holder_id, kycTarget.nextStatus);
      showToast(
        `${kycTarget.holder.name}'s KYC status set to ${kycTarget.nextStatus}.`,
        kycTarget.nextStatus === 'VERIFIED' ? 'success' : 'info'
      );
      setKycTarget(null);
      reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setUpdatingKyc(false);
    }
  };

  const columns = [
    {
      key: 'name',
      header: 'Account holder',
      render: (r) => (
        <div>
          <span className="font-medium text-text block">{r.name}</span>
          <span className="text-12 text-text-muted font-mono">
            {r.phone}
            {r.email ? ` · ${r.email}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'holder_type',
      header: 'Holder type',
      render: (r) => (
        <span className="px-2 py-0.5 text-12 rounded-[4px] bg-neutral-bg text-text font-medium">
          {r.holder_type}
        </span>
      ),
    },
    {
      key: 'address',
      header: 'Address & DOB',
      render: (r) => (
        <div>
          <span className="text-13 text-text block truncate max-w-xs">{r.address || '—'}</span>
          <span className="text-12 text-text-muted">DOB: {r.date_of_birth || '—'}</span>
        </div>
      ),
    },
    {
      key: 'kyc_status',
      header: 'KYC status',
      render: (r) => <StatusBadge status={r.kyc_status} />,
    },
    {
      key: 'user_status',
      header: 'Account status',
      render: (r) => <StatusBadge status={r.user_status} />,
    },
    {
      key: 'created_at',
      header: 'Registered',
      render: (r) => <span className="text-12 text-text-muted">{formatDate(r.created_at)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {r.kyc_status !== 'VERIFIED' && (
            <Button
              variant="ghost"
              size="sm"
              className="text-success hover:text-success"
              onClick={() => setKycTarget({ holder: r, nextStatus: 'VERIFIED' })}
              title="Approve KYC"
            >
              <CheckCircle2 size={14} />
              <span>Approve</span>
            </Button>
          )}
          {r.kyc_status !== 'REJECTED' && (
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:text-danger"
              onClick={() => setKycTarget({ holder: r, nextStatus: 'REJECTED' })}
              title="Reject KYC"
            >
              <XCircle size={14} />
              <span>Reject</span>
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/admin/users/${r.user_id}`)}
            title="Open user profile"
          >
            <ExternalLink size={14} />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Account holders & KYC queue"
        subtitle="Review customer and agent identity verification statuses across the platform"
      />

      <FilterBar onReset={handleResetFilters}>
        <Input
          placeholder="Search name, phone or email..."
          value={search}
          maxLength={60}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          className="w-60 sm:w-72"
        />

        <Select
          value={kycStatus}
          onChange={(e) => {
            setKycStatus(e.target.value);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">All KYC statuses</option>
          {Object.entries(KYC_STATUSES).map(([k, v]) => (
            <option key={k} value={v}>
              {v}
            </option>
          ))}
        </Select>

        <Select
          value={holderType}
          onChange={(e) => {
            setHolderType(e.target.value);
            setPage(1);
          }}
          className="w-36"
        >
          <option value="">All types</option>
          <option value="CUSTOMER">CUSTOMER</option>
          <option value="AGENT">AGENT</option>
        </Select>
      </FilterBar>

      {loading && !holdersData ? (
        <Skeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load account holders"
          onRetry={reload}
        />
      ) : (
        <DataTable
          columns={columns}
          data={holdersData?.items || []}
          keyField="holder_id"
          onRowClick={(row) => navigate(`/admin/users/${row.user_id}`)}
          pagination={holdersData}
          onPageChange={(newPage) => setPage(newPage)}
          emptyMessage="No account holders matched the current filters."
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(kycTarget)}
        onClose={() => setKycTarget(null)}
        onConfirm={handleConfirmKyc}
        title={`Set KYC status to ${kycTarget?.nextStatus}`}
        message={`Confirm changing ${kycTarget?.holder?.name}'s (${kycTarget?.holder?.phone}) KYC verification status to ${kycTarget?.nextStatus}?`}
        tone={kycTarget?.nextStatus === 'REJECTED' ? 'danger' : 'primary'}
        confirmText={`Set ${kycTarget?.nextStatus}`}
        loading={updatingKyc}
      />
    </div>
  );
}
