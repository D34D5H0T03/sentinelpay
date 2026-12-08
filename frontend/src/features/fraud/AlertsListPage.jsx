import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FolderPlus, Play } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import DataTable from '../../components/ui/DataTable';
import FilterBar from '../../components/ui/FilterBar';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Textarea from '../../components/ui/Textarea';
import StatusBadge from '../../components/ui/StatusBadge';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../lib/useAsync';
import * as fraudApi from '../../api/fraud';
import { formatDate } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import {
  ALERT_STATUSES,
  RISK_SEVERITIES,
  RISK_RULES,
  RISK_RULE_LABELS,
} from '../../lib/constants';

export default function AlertsListPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAnalyst = Boolean(user?.roles?.includes('FRAUD_ANALYST'));
  const canRunRules = isAnalyst || Boolean(user?.roles?.includes('ADMIN'));

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [rule, setRule] = useState('');
  const [severity, setSeverity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const [selectedAlertIds, setSelectedAlertIds] = useState([]);
  const [createCaseOpen, setCreateCaseOpen] = useState(false);
  const [caseNote, setCaseNote] = useState('');
  const [caseError, setCaseError] = useState('');
  const [creatingCase, setCreatingCase] = useState(false);

  const [runRulesOpen, setRunRulesOpen] = useState(false);
  const [runAsOf, setRunAsOf] = useState('');
  const [runError, setRunError] = useState('');
  const [runningRules, setRunningRules] = useState(false);

  const {
    data: alertsData,
    loading,
    error,
    reload,
  } = useAsync(
    () =>
      fraudApi.listAlerts({
        status: status || undefined,
        rule: rule || undefined,
        severity: severity || undefined,
        from: from || undefined,
        to: to || undefined,
        page,
        pageSize: 10,
      }),
    [page, status, rule, severity, from, to]
  );

  const handleOpenCreateCaseModal = () => {
    if (selectedAlertIds.length === 0) return;
    setCaseNote('');
    setCaseError('');
    setCreateCaseOpen(true);
  };

  const handleCloseCreateCaseModal = () => {
    setCreateCaseOpen(false);
    setCaseNote('');
    setCaseError('');
  };

  const handleCreateCaseFromSelected = async (e) => {
    e.preventDefault();
    if (selectedAlertIds.length === 0 || creatingCase) return;
    const cleanNote = caseNote.trim();
    if (cleanNote && (cleanNote.length < 2 || cleanNote.length > 1000)) {
      setCaseError('Initial note must be 2 to 1000 characters if provided.');
      return;
    }
    setCreatingCase(true);
    setCaseError('');
    try {
      const newCase = await fraudApi.createCase({
        alertIds: selectedAlertIds,
        note: cleanNote || undefined,
      });
      showToast(`Case ${newCase.case_no} created with ${selectedAlertIds.length} alerts.`, 'success');
      setSelectedAlertIds([]);
      handleCloseCreateCaseModal();
      navigate(`/fraud/cases/${newCase.case_id}`);
    } catch (err) {
      setCaseError(getErrorMessage(err));
    } finally {
      setCreatingCase(false);
    }
  };

  const handleOpenRunRulesModal = () => {
    setRunAsOf('');
    setRunError('');
    setRunRulesOpen(true);
  };

  const handleCloseRunRulesModal = () => {
    setRunRulesOpen(false);
    setRunAsOf('');
    setRunError('');
  };

  const handleRunRules = async (e) => {
    e.preventDefault();
    if (runningRules) return;
    setRunningRules(true);
    setRunError('');
    try {
      const asOfValue = runAsOf ? `${runAsOf.replace('T', ' ')}:00` : undefined;
      const res = await fraudApi.runRules({ asOf: asOfValue });
      showToast(`Detection engine finished. ${res.alerts_created} new alerts generated.`, 'success');
      handleCloseRunRulesModal();
      reload();
    } catch (err) {
      setRunError(getErrorMessage(err));
    } finally {
      setRunningRules(false);
    }
  };

  const handleResetFilters = () => {
    setStatus('');
    setRule('');
    setSeverity('');
    setFrom('');
    setTo('');
    setSelectedAlertIds([]);
    setPage(1);
  };

  const columns = [
    {
      key: 'alert_id',
      header: 'Alert ID',
      render: (r) => <span className="font-mono text-12 font-medium text-text">#{r.alert_id}</span>,
    },
    {
      key: 'rule_code',
      header: 'Rule',
      render: (r) => <span>{RISK_RULE_LABELS[r.rule_code] || r.rule_code}</span>,
    },
    {
      key: 'severity',
      header: 'Severity',
      render: (r) => <StatusBadge status={r.severity} />,
    },
    {
      key: 'wallet_no',
      header: 'Wallet number',
      render: (r) => <span className="font-mono text-12 text-text">{r.wallet_no}</span>,
    },
    {
      key: 'window',
      header: 'Inspection window',
      render: (r) => (
        <span className="text-12 text-text-muted">
          {formatDate(r.window_start)} – {formatDate(r.window_end)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'created_at',
      header: 'Created at',
      align: 'right',
      render: (r) => <span className="text-12 text-text-muted">{formatDate(r.created_at)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fraud risk alerts"
        subtitle="Automated alerts generated by velocity, structuring, and rapid in-out flow engines"
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canRunRules && (
              <Button variant="secondary" onClick={handleOpenRunRulesModal}>
                <Play size={16} />
                <span>Run detection engine</span>
              </Button>
            )}
            {isAnalyst && selectedAlertIds.length > 0 && (
              <Button variant="primary" onClick={handleOpenCreateCaseModal}>
                <FolderPlus size={16} />
                <span>Create case from selected ({selectedAlertIds.length})</span>
              </Button>
            )}
          </div>
        }
      />

      <FilterBar onReset={handleResetFilters}>
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setSelectedAlertIds([]);
            setPage(1);
          }}
          className="w-32"
        >
          <option value="">All statuses</option>
          {Object.entries(ALERT_STATUSES).map(([k, v]) => (
            <option key={k} value={v}>
              {v}
            </option>
          ))}
        </Select>

        <Select
          value={rule}
          onChange={(e) => {
            setRule(e.target.value);
            setSelectedAlertIds([]);
            setPage(1);
          }}
          className="w-40"
        >
          <option value="">All rules</option>
          {Object.entries(RISK_RULES).map(([k, v]) => (
            <option key={k} value={v}>
              {RISK_RULE_LABELS[v] || v}
            </option>
          ))}
        </Select>

        <Select
          value={severity}
          onChange={(e) => {
            setSeverity(e.target.value);
            setSelectedAlertIds([]);
            setPage(1);
          }}
          className="w-32"
        >
          <option value="">All severities</option>
          {Object.entries(RISK_SEVERITIES).map(([k, v]) => (
            <option key={k} value={v}>
              {v}
            </option>
          ))}
        </Select>

        <Input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(e) => {
            const nextFrom = e.target.value;
            setFrom(nextFrom);
            if (to && nextFrom && nextFrom > to) setTo('');
            setSelectedAlertIds([]);
            setPage(1);
          }}
          className="w-36"
        />

        <Input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(e) => {
            const nextTo = e.target.value;
            if (from && nextTo && nextTo < from) setFrom('');
            setTo(nextTo);
            setSelectedAlertIds([]);
            setPage(1);
          }}
          className="w-36"
        />
      </FilterBar>

      {loading && !alertsData ? (
        <Skeleton variant="table" rows={6} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load fraud alerts"
          onRetry={reload}
        />
      ) : (
        <DataTable
          columns={columns}
          data={alertsData?.items || []}
          keyField="alert_id"
          selectable={isAnalyst}
          isRowSelectable={(row) => row.status === 'OPEN'}
          selectedKeys={selectedAlertIds}
          onSelectionChange={setSelectedAlertIds}
          onRowClick={(row) => navigate(`/fraud/alerts/${row.alert_id}`)}
          pagination={alertsData}
          onPageChange={(newPage) => {
            setSelectedAlertIds([]);
            setPage(newPage);
          }}
          emptyMessage="No fraud alerts matched the filters."
        />
      )}

      {/* Create Case Modal */}
      <Modal
        isOpen={createCaseOpen}
        onClose={handleCloseCreateCaseModal}
        title={`Create investigation case (${selectedAlertIds.length} selected)`}
      >
        <form onSubmit={handleCreateCaseFromSelected} className="space-y-4">
          <p className="text-14 text-text-muted">
            Selected open alerts will be linked to this investigation case and moved to IN_CASE status.
          </p>

          {caseError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {caseError}
            </div>
          )}

          <Textarea
            label="Initial summary note (optional)"
            value={caseNote}
            onChange={(e) => setCaseNote(e.target.value)}
            placeholder="Summarize why these alerts warrant investigation..."
            maxLength={1000}
            rows={3}
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleCloseCreateCaseModal}
              disabled={creatingCase}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={creatingCase}
              loadingText="Creating case..."
            >
              Create case
            </Button>
          </div>
        </form>
      </Modal>

      {/* Run Fraud Detection Modal */}
      <Modal
        isOpen={runRulesOpen}
        onClose={handleCloseRunRulesModal}
        title="Run fraud detection engine"
      >
        <form onSubmit={handleRunRules} className="space-y-4">
          <p className="text-14 text-text-muted">
            Evaluates active velocity, structuring, and rapid in-out flow rules against completed wallet transfers. Leave the reference timestamp empty to evaluate as of right now.
          </p>

          {runError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {runError}
            </div>
          )}

          <Input
            label="Evaluation reference time (optional, Dhaka time)"
            type="datetime-local"
            value={runAsOf}
            onChange={(e) => setRunAsOf(e.target.value)}
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleCloseRunRulesModal}
              disabled={runningRules}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={runningRules}
              loadingText="Evaluating..."
            >
              Run rules now
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
