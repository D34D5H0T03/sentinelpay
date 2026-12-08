import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { CheckCircle2, Send, Check } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import StatusBadge from '../../components/ui/StatusBadge';
import Select from '../../components/ui/Select';
import Textarea from '../../components/ui/Textarea';
import Modal from '../../components/ui/Modal';
import DataTable from '../../components/ui/DataTable';
import Timeline from '../../components/ui/Timeline';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAuth } from '../../auth/AuthContext';
import { useAsync } from '../../lib/useAsync';
import * as fraudApi from '../../api/fraud';
import { formatDate } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import {
  CASE_OUTCOMES,
  CASE_OUTCOME_LABELS,
  RISK_RULE_LABELS,
} from '../../lib/constants';

export default function CaseDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAnalyst = Boolean(user?.roles?.includes('FRAUD_ANALYST'));

  const {
    data: fraudCase,
    loading,
    error,
    reload,
  } = useAsync(() => fraudApi.getCase(id), [id]);

  const { data: statsData } = useAsync(() => fraudApi.stats(), []);
  const analysts = (statsData?.open_cases_per_analyst || []).filter(
    (a) => !a.status || a.status === 'ACTIVE'
  );

  // Add note form state
  const [noteBody, setNoteBody] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  // Close case modal state
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [outcome, setOutcome] = useState('CONFIRMED_FRAUD');
  const [closeNote, setCloseNote] = useState('');
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const isClosed = fraudCase?.status === 'CLOSED';

  const handleOpenCloseModal = () => {
    setOutcome('CONFIRMED_FRAUD');
    setCloseNote('');
    setCloseError('');
    setCloseModalOpen(true);
  };

  const handleCloseCloseModal = () => {
    setCloseModalOpen(false);
    setOutcome('CONFIRMED_FRAUD');
    setCloseNote('');
    setCloseError('');
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    const cleanNote = noteBody.trim();
    if (cleanNote.length < 2) {
      showToast('Note must be at least 2 characters.', 'error');
      return;
    }
    if (cleanNote.length > 2000) {
      showToast('Note must not exceed 2000 characters.', 'error');
      return;
    }

    setAddingNote(true);
    try {
      await fraudApi.addCaseEvent(id, { body: cleanNote });
      showToast('Note added to case event log.', 'success');
      setNoteBody('');
      reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setAddingNote(false);
    }
  };

  const handleCloseCase = async (e) => {
    e.preventDefault();
    const cleanCloseNote = closeNote.trim();
    if (cleanCloseNote.length < 2) {
      setCloseError('Closing note must be at least 2 characters.');
      return;
    }
    if (cleanCloseNote.length > 1000) {
      setCloseError('Closing note must not exceed 1000 characters.');
      return;
    }

    setClosing(true);
    setCloseError('');
    try {
      await fraudApi.closeCase(id, { outcome, note: cleanCloseNote });
      showToast('Case closed successfully.', 'info');
      handleCloseCloseModal();
      reload();
    } catch (err) {
      setCloseError(getErrorMessage(err));
    } finally {
      setClosing(false);
    }
  };

  const handleAnalystChange = async (e) => {
    const raw = e.target.value;
    const assignedAnalystId = raw === '' ? null : Number(raw);
    try {
      await fraudApi.updateCase(id, { assignedAnalystId });
      showToast('Analyst reassigned.', 'success');
      reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    }
  };

  const handleStatusChange = async (e) => {
    const nextStatus = e.target.value;
    if (!nextStatus || nextStatus === fraudCase?.status) return;
    setUpdatingStatus(true);
    try {
      await fraudApi.updateCase(id, { status: nextStatus });
      showToast(`Case status set to ${nextStatus}.`, 'success');
      reload();
    } catch (err) {
      showToast(getErrorMessage(err), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <Skeleton variant="text" rows={2} />
        <Skeleton variant="rect" height={160} />
        <Skeleton variant="table" rows={4} />
      </div>
    );
  }

  if (error || !fraudCase) {
    return (
      <ErrorState
        error={error}
        title="Could not load fraud case"
        onRetry={reload}
      />
    );
  }

  const alertColumns = [
    {
      key: 'alert_id',
      header: 'Alert ID',
      render: (r) => (
        <Link
          to={`/fraud/alerts/${r.alert_id}`}
          className="font-mono text-12 font-medium text-primary hover:underline"
        >
          #{r.alert_id}
        </Link>
      ),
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
      header: 'Wallet',
      render: (r) => <span className="font-mono text-12 text-text">{r.wallet_no}</span>,
    },
    {
      key: 'status',
      header: 'Alert status',
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'created_at',
      header: 'Triggered at',
      align: 'right',
      render: (r) => <span className="text-12 text-text-muted">{formatDate(r.created_at)}</span>,
    },
  ];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader
        title={`Investigation Case: ${fraudCase.case_no}`}
        subtitle={`Opened ${formatDate(fraudCase.opened_at)}${fraudCase.closed_at ? ` · Closed ${formatDate(fraudCase.closed_at)}` : ''}`}
        backTo="/fraud/cases"
        backLabel="Back to Cases"
        action={
          isAnalyst &&
          !isClosed && (
            <Button variant="primary" onClick={handleOpenCloseModal}>
              <CheckCircle2 size={16} />
              <span>Close case</span>
            </Button>
          )
        }
      />

      {/* Header Case Details Card */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-border gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={fraudCase.status} />
            {isAnalyst && !isClosed && (
              <Select
                aria-label="Case investigation status"
                value={fraudCase.status}
                onChange={handleStatusChange}
                disabled={updatingStatus}
                className="w-40"
              >
                <option value="OPEN">OPEN</option>
                <option value="INVESTIGATING">INVESTIGATING</option>
              </Select>
            )}
            {fraudCase.outcome && (
              <span className="text-12 font-semibold text-text px-2 py-0.5 rounded-[4px] bg-neutral-bg">
                Outcome: {CASE_OUTCOME_LABELS[fraudCase.outcome] || fraudCase.outcome}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-12 font-medium text-text-muted">Assigned analyst:</span>
            {isAnalyst && !isClosed ? (
              <Select
                value={fraudCase.assigned_analyst_id ? String(fraudCase.assigned_analyst_id) : ''}
                onChange={handleAnalystChange}
                className="w-52"
              >
                <option value="">Unassigned</option>
                {analysts.map((a) => (
                  <option key={a.analyst_id} value={String(a.analyst_id)}>
                    {a.name}
                  </option>
                ))}
                {fraudCase.assigned_analyst_id &&
                  !analysts.some((a) => String(a.analyst_id) === String(fraudCase.assigned_analyst_id)) && (
                    <option value={String(fraudCase.assigned_analyst_id)}>
                      {fraudCase.assigned_analyst_name || `Analyst #${fraudCase.assigned_analyst_id}`}
                    </option>
                  )}
              </Select>
            ) : (
              <span className="text-14 font-medium text-text">
                {fraudCase.assigned_analyst_name || 'Unassigned'}
              </span>
            )}
          </div>
        </div>

        {fraudCase.note && (
          <div className="mt-4 p-3 rounded-[6px] bg-surface-subtle border border-border text-14 text-text">
            <span className="font-semibold block mb-0.5">Case summary</span>
            <p className="text-text-muted leading-relaxed">{fraudCase.note}</p>
          </div>
        )}
      </Card>

      {/* Linked Risk Alerts */}
      <Card title={`Linked risk alerts (${fraudCase.alerts?.length || 0})`}>
        <DataTable
          columns={alertColumns}
          data={fraudCase.alerts || []}
          keyField="alert_id"
          emptyMessage="No risk alerts currently linked to this case."
        />
      </Card>

      {/* Case Events Timeline */}
      <Card title="Investigation audit trail">
        <Timeline events={fraudCase.events || []} />
      </Card>

      {/* Add Note Form (if open) */}
      {isAnalyst && !isClosed && (
        <Card title="Add analyst log note">
          <form onSubmit={handleAddNote} className="space-y-3">
            <Textarea
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Record findings, interview notes, or recommendations..."
              minLength={2}
              maxLength={2000}
              rows={3}
              required
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="secondary"
                loading={addingNote}
                loadingText="Posting..."
              >
                <Send size={14} />
                <span>Post note</span>
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Close Case Modal */}
      <Modal
        isOpen={closeModalOpen}
        onClose={handleCloseCloseModal}
        title={`Close case ${fraudCase.case_no}`}
      >
        <form onSubmit={handleCloseCase} className="space-y-4">
          <p className="text-14 text-text-muted">
            Select a conclusive outcome and record justification. Closing a case is logged permanently in the system audit trail.
          </p>

          {closeError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {closeError}
            </div>
          )}

          <Select
            label="Investigation outcome"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value)}
            required
          >
            {Object.entries(CASE_OUTCOMES).map(([k, v]) => (
              <option key={k} value={v}>
                {CASE_OUTCOME_LABELS[v] || v}
              </option>
            ))}
          </Select>

          <Textarea
            label="Closing note & justification"
            value={closeNote}
            onChange={(e) => setCloseNote(e.target.value)}
            placeholder="Document evidence supporting this conclusion..."
            minLength={2}
            maxLength={1000}
            rows={3}
            required
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleCloseCloseModal}
              disabled={closing}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={closing}
              loadingText="Closing case..."
            >
              Confirm closure
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
