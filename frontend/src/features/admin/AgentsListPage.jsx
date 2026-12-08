import React, { useRef, useState } from 'react';
import { Store, Plus, Coins, Pencil } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import DataTable from '../../components/ui/DataTable';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import MoneyText from '../../components/ui/MoneyText';
import StatusBadge from '../../components/ui/StatusBadge';
import Modal from '../../components/ui/Modal';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import * as adminApi from '../../api/admin';
import { isValidPhone, isValidAmount, utf8ByteLength } from '../../lib/validators';
import { formatMoney, getDhakaToday } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';

export default function AgentsListPage() {
  const { showToast } = useToast();

  const {
    data: agents,
    loading,
    error,
    reload,
  } = useAsync(() => adminApi.listAgents());

  const EMPTY_AGENT_FORM = {
    name: '',
    phone: '',
    email: '',
    date_of_birth: '',
    address: '',
    password: '',
    agent_code: '',
    outlet_name: '',
    district: 'Dhaka',
    commission_rate: '0.0040',
  };

  // Create Agent modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [agentForm, setAgentForm] = useState(EMPTY_AGENT_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Load Float modal state
  const [floatModalOpen, setFloatModalOpen] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState(null);
  const [floatAmount, setFloatAmount] = useState('');
  const [confirmFloatOpen, setConfirmFloatOpen] = useState(false);
  const [loadingFloat, setLoadingFloat] = useState(false);
  const floatIdempotencyKeyRef = useRef(crypto.randomUUID());

  // Edit Agent modal state
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({
    outlet_name: '',
    district: '',
    commission_rate: '0.0040',
  });
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState('');

  const handleOpenCreateAgent = () => {
    setAgentForm(EMPTY_AGENT_FORM);
    setCreateError('');
    setCreateModalOpen(true);
  };

  const handleCloseCreateAgent = () => {
    setCreateModalOpen(false);
    setAgentForm(EMPTY_AGENT_FORM);
    setCreateError('');
  };

  const handleOpenLoadFloat = (agent) => {
    floatIdempotencyKeyRef.current = crypto.randomUUID();
    setSelectedAgent(agent);
    setFloatAmount('');
    setFloatModalOpen(true);
  };

  const handleOpenEditAgent = (agent) => {
    setEditTarget(agent);
    setEditForm({
      outlet_name: agent.agent_profile?.outlet_name || '',
      district: agent.agent_profile?.district || '',
      commission_rate:
        agent.agent_profile?.commission_rate != null
          ? String(agent.agent_profile.commission_rate)
          : '0.0040',
    });
    setEditError('');
  };

  const handleCloseEditAgent = () => {
    setEditTarget(null);
    setEditError('');
  };

  const handleEditAgent = async (e) => {
    e.preventDefault();
    if (!editTarget || editing) return;
    const cleanOutlet = editForm.outlet_name.trim();
    const cleanDistrict = editForm.district.trim();
    const cleanCommission = editForm.commission_rate.trim();

    if (cleanOutlet.length < 2 || cleanOutlet.length > 100) {
      setEditError('Outlet name must be 2 to 100 characters.');
      return;
    }
    if (cleanDistrict.length < 2 || cleanDistrict.length > 50) {
      setEditError('District must be 2 to 50 characters.');
      return;
    }
    if (
      !/^\d+(?:\.\d{1,4})?$/.test(cleanCommission) ||
      Number(cleanCommission) < 0 ||
      Number(cleanCommission) > 1
    ) {
      setEditError('Commission rate must be a decimal between 0 and 1 (up to 4 decimals).');
      return;
    }

    setEditing(true);
    setEditError('');
    try {
      const targetId = editTarget.holder_id ?? editTarget.user_id;
      await adminApi.updateAgent(targetId, {
        outletName: cleanOutlet,
        district: cleanDistrict,
        commissionRate: cleanCommission,
      });
      showToast('Agent profile updated.', 'success');
      handleCloseEditAgent();
      reload();
    } catch (err) {
      setEditError(getErrorMessage(err));
    } finally {
      setEditing(false);
    }
  };

  const handleCreateAgent = async (e) => {
    e.preventDefault();
    const cleanName = agentForm.name.trim();
    const cleanCode = agentForm.agent_code.trim();
    const cleanOutlet = agentForm.outlet_name.trim();
    const cleanAddress = agentForm.address.trim();
    const cleanCommission = agentForm.commission_rate.trim();
    const today = getDhakaToday();

    if (cleanName.length < 2 || cleanName.length > 100) {
      setCreateError('Contact person name must be 2 to 100 characters.');
      return;
    }
    if (!isValidPhone(agentForm.phone)) {
      setCreateError('Enter a valid 11-digit Bangladeshi mobile number.');
      return;
    }
    if (cleanCode.length < 3 || cleanCode.length > 20) {
      setCreateError('Agent code must be 3 to 20 characters.');
      return;
    }
    if (cleanOutlet.length < 2 || cleanOutlet.length > 100) {
      setCreateError('Outlet name must be 2 to 100 characters.');
      return;
    }
    if (!agentForm.date_of_birth || agentForm.date_of_birth.slice(0, 4) < '1000' || agentForm.date_of_birth > today) {
      setCreateError('Enter a valid date of birth.');
      return;
    }
    if (cleanAddress.length < 2 || cleanAddress.length > 255) {
      setCreateError('Address must be 2 to 255 characters.');
      return;
    }
    if (agentForm.password.length < 8 || utf8ByteLength(agentForm.password) > 72) {
      setCreateError('Password must be 8 to 72 UTF-8 bytes.');
      return;
    }
    if (
      !/^\d+(?:\.\d{1,4})?$/.test(cleanCommission) ||
      Number(cleanCommission) < 0 ||
      Number(cleanCommission) > 1
    ) {
      setCreateError('Commission rate must be a decimal between 0 and 1 (up to 4 decimals).');
      return;
    }

    setCreating(true);
    setCreateError('');
    try {
      await adminApi.createAgent(agentForm);
      showToast('Agent profile and float wallet created.', 'success');
      handleCloseCreateAgent();
      reload();
    } catch (err) {
      setCreateError(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmFloatLoad = async () => {
    if (!selectedAgent || !floatAmount) return;
    setLoadingFloat(true);
    try {
      await adminApi.loadFloat({
        agentWalletNo: selectedAgent.wallet_no,
        amount: floatAmount.trim(),
        idempotencyKey: floatIdempotencyKeyRef.current,
      });
      showToast(`Loaded ৳ ${floatAmount} float to ${selectedAgent.wallet_no}.`, 'success');
      setConfirmFloatOpen(false);
      setFloatModalOpen(false);
      reload();
    } catch (err) {
      floatIdempotencyKeyRef.current = crypto.randomUUID();
      showToast(getErrorMessage(err), 'error');
    } finally {
      setLoadingFloat(false);
    }
  };

  const columns = [
    {
      key: 'agent_code',
      header: 'Agent code',
      render: (r) => (
        <span className="font-mono text-12 font-medium text-text">
          {r.agent_profile?.agent_code || r.wallet_no}
        </span>
      ),
    },
    {
      key: 'outlet',
      header: 'Outlet name & district',
      render: (r) => (
        <div>
          <span className="font-medium text-text block">{r.agent_profile?.outlet_name}</span>
          <span className="text-12 text-text-muted">{r.agent_profile?.district}</span>
        </div>
      ),
    },
    {
      key: 'holder',
      header: 'Agent holder',
      render: (r) => (
        <div>
          <span className="text-14 text-text block">{r.name}</span>
          <span className="text-12 text-text-muted font-mono">{r.phone}</span>
        </div>
      ),
    },
    {
      key: 'commission',
      header: 'Commission rate',
      render: (r) => (
        <span className="text-12 font-mono text-text">
          {((r.agent_profile?.commission_rate || 0.004) * 100).toFixed(2)}%
        </span>
      ),
    },
    {
      key: 'balance',
      header: 'Float balance',
      align: 'right',
      render: (r) => <MoneyText amount={r.balance} size="15" weight="semibold" />,
    },
    {
      key: 'wallet_status',
      header: 'Float status',
      render: (r) => <StatusBadge status={r.wallet_status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleOpenEditAgent(r)}
            title="Edit outlet details & commission rate"
          >
            <Pencil size={14} />
            <span>Edit</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleOpenLoadFloat(r)}
            disabled={r.wallet_status !== 'ACTIVE'}
            title={r.wallet_status !== 'ACTIVE' ? `Float wallet is ${r.wallet_status}` : undefined}
          >
            <Coins size={14} />
            <span>Load float</span>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent network"
        subtitle="Registered cash shops, float balances, and liquidity replenishment"
        action={
          <Button variant="primary" onClick={handleOpenCreateAgent}>
            <Plus size={16} />
            <span>Create agent</span>
          </Button>
        }
      />

      {loading && !agents ? (
        <Skeleton variant="table" rows={4} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load agents"
          onRetry={reload}
        />
      ) : (
        <DataTable
          columns={columns}
          data={agents || []}
          keyField="user_id"
          emptyMessage="No agents registered in the network."
        />
      )}

      {/* Create Agent Modal */}
      <Modal
        isOpen={createModalOpen}
        onClose={handleCloseCreateAgent}
        title="Register new agent outlet"
      >
        <form onSubmit={handleCreateAgent} className="space-y-4">
          <p className="text-14 text-text-muted">
            Creates an agent login account, agent profile, and a dedicated float wallet with ledger backing.
          </p>

          {createError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {createError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Agent code"
              value={agentForm.agent_code}
              onChange={(e) => setAgentForm({ ...agentForm, agent_code: e.target.value })}
              placeholder="e.g. AG-DHK-003"
              required
            />

            <Input
              label="Outlet name"
              value={agentForm.outlet_name}
              onChange={(e) => setAgentForm({ ...agentForm, outlet_name: e.target.value })}
              placeholder="e.g. City MFS Telecom"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Contact person name"
              value={agentForm.name}
              onChange={(e) => setAgentForm({ ...agentForm, name: e.target.value })}
              placeholder="e.g. Jamal Hossain"
              required
            />

            <Input
              label="Mobile phone"
              type="tel"
              value={agentForm.phone}
              onChange={(e) => setAgentForm({ ...agentForm, phone: e.target.value })}
              placeholder="01XXXXXXXXX"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Email (optional)"
              type="email"
              value={agentForm.email}
              onChange={(e) => setAgentForm({ ...agentForm, email: e.target.value })}
              placeholder="outlet@sentinelpay.test"
            />

            <Input
              label="Date of birth"
              type="date"
              value={agentForm.date_of_birth}
              onChange={(e) => setAgentForm({ ...agentForm, date_of_birth: e.target.value })}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Outlet address"
              value={agentForm.address}
              onChange={(e) => setAgentForm({ ...agentForm, address: e.target.value })}
              placeholder="Market, Road, District"
              required
            />

            <Input
              label="Initial password"
              type="password"
              value={agentForm.password}
              onChange={(e) => setAgentForm({ ...agentForm, password: e.target.value })}
              placeholder="At least 8 characters"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="District"
              value={agentForm.district}
              onChange={(e) => setAgentForm({ ...agentForm, district: e.target.value })}
              required
            >
              <option value="Dhaka">Dhaka</option>
              <option value="Chattogram">Chattogram</option>
              <option value="Sylhet">Sylhet</option>
              <option value="Khulna">Khulna</option>
              <option value="Rajshahi">Rajshahi</option>
            </Select>

            <Input
              label="Commission rate (decimal)"
              value={agentForm.commission_rate}
              onChange={(e) => setAgentForm({ ...agentForm, commission_rate: e.target.value })}
              placeholder="0.0040 (0.4%)"
              hint="Standard rate is 0.0040"
              required
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleCloseCreateAgent}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={creating}
              loadingText="Creating..."
            >
              Register agent
            </Button>
          </div>
        </form>
      </Modal>

      {/* Load Float Step 1: Input Modal */}
      <Modal
        isOpen={floatModalOpen}
        onClose={() => setFloatModalOpen(false)}
        title={`Load float to ${selectedAgent?.agent_profile?.outlet_name || selectedAgent?.wallet_no}`}
      >
        <div className="space-y-4">
          <p className="text-14 text-text-muted">
            Float loads disburse e-money from the system SETTLEMENT ledger account to the agent float wallet.
          </p>

          <div className="p-3 bg-surface-subtle border border-border rounded-[6px] flex items-center justify-between text-12">
            <span className="text-text-muted">Current float:</span>
            <MoneyText amount={selectedAgent?.balance} weight="semibold" />
          </div>

          <Input
            label="Float allocation amount"
            prefix="৳"
            value={floatAmount}
            onChange={(e) => {
              floatIdempotencyKeyRef.current = crypto.randomUUID();
              setFloatAmount(e.target.value);
            }}
            placeholder="50000.00"
            required
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setFloatModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (isValidAmount(floatAmount)) {
                  setConfirmFloatOpen(true);
                } else {
                  showToast('Enter a valid amount.', 'error');
                }
              }}
              disabled={!isValidAmount(floatAmount)}
            >
              Review float load
            </Button>
          </div>
        </div>
      </Modal>

      {/* Load Float Step 2: Confirm Dialog */}
      <ConfirmDialog
        isOpen={confirmFloatOpen}
        onClose={() => setConfirmFloatOpen(false)}
        onConfirm={handleConfirmFloatLoad}
        title="Confirm float replenishment"
        message={`Confirm transferring ৳ ${floatAmount} from SETTLEMENT to agent float wallet ${selectedAgent?.wallet_no}?`}
        confirmText="Confirm float load"
        loading={loadingFloat}
        loadingText="Posting float transfer..."
      />

      {/* Edit Agent Modal */}
      <Modal
        isOpen={Boolean(editTarget)}
        onClose={handleCloseEditAgent}
        title={`Edit agent: ${editTarget?.agent_profile?.agent_code || editTarget?.wallet_no}`}
      >
        <form onSubmit={handleEditAgent} className="space-y-4">
          <p className="text-14 text-text-muted">
            Update outlet display details and commission rate for {editTarget?.name} ({editTarget?.phone}).
          </p>

          {editError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {editError}
            </div>
          )}

          <Input
            label="Outlet name"
            value={editForm.outlet_name}
            minLength={2}
            maxLength={100}
            onChange={(e) => setEditForm({ ...editForm, outlet_name: e.target.value })}
            required
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="District"
              value={editForm.district}
              minLength={2}
              maxLength={50}
              onChange={(e) => setEditForm({ ...editForm, district: e.target.value })}
              required
            />

            <Input
              label="Commission rate (0–1)"
              value={editForm.commission_rate}
              onChange={(e) => setEditForm({ ...editForm, commission_rate: e.target.value })}
              placeholder="0.0040"
              hint="Decimal up to 4 fractional digits"
              required
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handleCloseEditAgent}
              disabled={editing}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={editing}
              loadingText="Saving..."
            >
              Save changes
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
