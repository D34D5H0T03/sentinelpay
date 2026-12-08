import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ExternalLink, ShieldCheck, Pencil, ArrowLeftRight } from 'lucide-react';
import PageHeader from '../../components/layout/PageHeader';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import MoneyText from '../../components/ui/MoneyText';
import StatusBadge from '../../components/ui/StatusBadge';
import Modal from '../../components/ui/Modal';
import Input from '../../components/ui/Input';
import Select from '../../components/ui/Select';
import Textarea from '../../components/ui/Textarea';
import Skeleton from '../../components/ui/Skeleton';
import ErrorState from '../../components/ui/ErrorState';
import { useToast } from '../../components/ui/Toast';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../auth/AuthContext';
import * as walletsApi from '../../api/wallets';
import * as txApi from '../../api/transactions';
import { formatDate, formatMoney } from '../../lib/format';
import { getErrorMessage } from '../../lib/errors';
import { isValidAmount } from '../../lib/validators';

export default function MyWalletsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const {
    data: wallets,
    loading,
    error,
    reload,
  } = useAsync(() => walletsApi.listWallets());

  const { data: globalLimits } = useAsync(() => walletsApi.getGlobalLimits());

  const [openModal, setOpenModal] = useState(false);
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Rename Wallet modal state
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameLabel, setRenameLabel] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState('');

  // Move Money Between Own Wallets modal state
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveFromId, setMoveFromId] = useState('');
  const [moveToId, setMoveToId] = useState('');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const moveIdempotencyKeyRef = useRef(crypto.randomUUID());

  const activeWallets = (wallets || []).filter((w) => w.status === 'ACTIVE');
  const canSelfTransfer = activeWallets.length >= 2;

  const handleOpenMoveModal = () => {
    if (!canSelfTransfer) return;
    moveIdempotencyKeyRef.current = crypto.randomUUID();
    setMoveFromId(String(activeWallets[0].wallet_id));
    setMoveToId(String(activeWallets[1].wallet_id));
    setMoveAmount('');
    setMoveNote('');
    setMoveError('');
    setMoveOpen(true);
  };

  const handleCloseMoveModal = () => {
    setMoveOpen(false);
    setMoveAmount('');
    setMoveNote('');
    setMoveError('');
  };

  const handleMoveMoney = async (e) => {
    e.preventDefault();
    if (moving) return;
    if (!moveFromId || !moveToId || moveFromId === moveToId) {
      setMoveError('Choose two different active wallets.');
      return;
    }
    const cleanAmt = moveAmount.trim();
    if (!isValidAmount(cleanAmt)) {
      setMoveError('Enter a valid amount greater than zero.');
      return;
    }
    if (moveNote.trim().length > 255) {
      setMoveError('Note must not exceed 255 characters.');
      return;
    }

    setMoving(true);
    setMoveError('');
    try {
      const txn = await txApi.selfTransfer({
        fromWalletId: moveFromId,
        toWalletId: moveToId,
        amount: cleanAmt,
        note: moveNote.trim() || undefined,
        idempotencyKey: moveIdempotencyKeyRef.current,
      });
      showToast(
        `Transferred ${formatMoney(txn.amount || cleanAmt)} between your wallets (Ref: ${txn.reference_no}).`,
        'success'
      );
      handleCloseMoveModal();
      reload();
    } catch (err) {
      moveIdempotencyKeyRef.current = crypto.randomUUID();
      setMoveError(getErrorMessage(err));
    } finally {
      setMoving(false);
    }
  };

  const handleOpenRenameModal = (wallet) => {
    setRenameTarget(wallet);
    setRenameLabel(wallet.label || '');
    setRenameError('');
  };

  const handleCloseRenameModal = () => {
    setRenameTarget(null);
    setRenameLabel('');
    setRenameError('');
  };

  const handleRenameWallet = async (e) => {
    e.preventDefault();
    if (!renameTarget) return;
    const clean = renameLabel.trim();
    if (!clean) {
      setRenameError('Wallet label is required.');
      return;
    }
    if (clean.length > 50) {
      setRenameError('Wallet label must not exceed 50 characters.');
      return;
    }
    setRenaming(true);
    setRenameError('');
    try {
      await walletsApi.renameWallet(renameTarget.wallet_id, { label: clean });
      showToast('Wallet label updated.', 'success');
      handleCloseRenameModal();
      reload();
    } catch (err) {
      setRenameError(getErrorMessage(err));
    } finally {
      setRenaming(false);
    }
  };

  const handleOpenCreateModal = () => {
    setLabel('');
    setCreateError('');
    setOpenModal(true);
  };

  const handleCloseCreateModal = () => {
    setOpenModal(false);
    setLabel('');
    setCreateError('');
  };

  const handleOpenWallet = async (e) => {
    e.preventDefault();
    if (!label.trim()) {
      setCreateError('Please provide a label for the wallet.');
      return;
    }

    setCreating(true);
    setCreateError('');
    try {
      await walletsApi.openWallet({ label: label.trim() });
      showToast('New wallet opened successfully.', 'success');
      handleCloseCreateModal();
      reload();
    } catch (err) {
      setCreateError(getErrorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My wallets"
        subtitle="Manage personal wallets, view balances, and check account limits"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={handleOpenMoveModal}
              disabled={!canSelfTransfer}
              title={
                !canSelfTransfer
                  ? 'You need at least two ACTIVE wallets to transfer between them'
                  : 'Move funds between your own wallets with zero fee'
              }
            >
              <ArrowLeftRight size={16} />
              <span>Move money</span>
            </Button>
            <Button variant="primary" onClick={handleOpenCreateModal}>
              <Plus size={16} />
              <span>Open another wallet</span>
            </Button>
          </div>
        }
      />

      {loading && !wallets ? (
        <Skeleton variant="table" rows={4} />
      ) : error ? (
        <ErrorState
          error={error}
          title="Could not load wallets"
          onRetry={reload}
        />
      ) : (
        <div className="space-y-6">
          {/* Wallets List */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {wallets?.map((w) => (
              <Card key={w.wallet_id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-15 font-semibold text-text">{w.label}</h3>
                      <span className="font-mono text-12 text-text-muted">{w.wallet_no}</span>
                    </div>
                    <StatusBadge status={w.status} />
                  </div>

                  <div className="mt-4 pt-3 border-t border-border">
                    <span className="text-12 text-text-muted block">Current balance</span>
                    <MoneyText amount={w.balance} size="28" weight="semibold" className="mt-0.5" />
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-12 gap-2">
                  <span className="text-text-muted">
                    Opened {formatDate(w.opened_at)}
                  </span>
                  <div className="flex items-center gap-3">
                    {w.status !== 'CLOSED' && (
                      <button
                        type="button"
                        onClick={() => handleOpenRenameModal(w)}
                        className="font-medium text-text-muted hover:text-text inline-flex items-center gap-1"
                      >
                        <Pencil size={12} />
                        <span>Rename</span>
                      </button>
                    )}
                    <Link
                      to={`/wallets/${w.wallet_id}`}
                      className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                    >
                      <span>View statement</span>
                      <ExternalLink size={12} />
                    </Link>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          {/* Limits Table & Info Note */}
          <Card
            title="Account limits schedule"
            subtitle="Global ceilings by verification tier — manage stricter personal caps per wallet from its statement page"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-14 text-left border-collapse">
                <thead className="bg-surface-subtle border-b border-border text-12 font-medium text-text-muted">
                  <tr>
                    <th className="px-4 py-2.5">Verification tier</th>
                    <th className="px-4 py-2.5 text-right">Max per transaction</th>
                    <th className="px-4 py-2.5 text-right">Max per day</th>
                    <th className="px-4 py-2.5 text-right">Max per month</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(['VERIFIED', 'UNVERIFIED', 'REJECTED']).map((tierKey) => {
                    const tier = globalLimits?.[tierKey];
                    const isCurrent = user?.kyc_status === tierKey;
                    return (
                      <tr
                        key={tierKey}
                        className={isCurrent ? 'bg-primary-subtle/40' : 'bg-surface'}
                      >
                        <td className="px-4 py-3 font-medium text-text">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={tierKey} />
                            {isCurrent && (
                              <span className="text-11 font-medium text-primary bg-primary-subtle px-2 py-0.5 rounded-full">
                                Your tier
                              </span>
                            )}
                          </div>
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
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 p-3 rounded-[6px] bg-surface-subtle border border-border text-12 text-text-muted flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <ShieldCheck size={16} className="text-primary shrink-0 mt-0.5" />
                <span>
                  Global ceilings are configured by SentinelPay based on verification status. To set lower personal caps for any individual wallet, open <span className="font-medium text-text">View statement</span> on that wallet card.
                </span>
              </div>
              {user?.kyc_status && user.kyc_status !== 'VERIFIED' && (
                <Link
                  to="/support?type=KYC_REVIEW"
                  className="font-medium text-primary hover:underline shrink-0"
                >
                  Request KYC verification
                </Link>
              )}
            </div>
          </Card>
        </div>
      )}

      {/* Open Wallet Modal */}
      <Modal
        isOpen={openModal}
        onClose={handleCloseCreateModal}
        title="Open another wallet"
      >
        <form onSubmit={handleOpenWallet} className="space-y-4">
          <p className="text-14 text-text-muted">
            You can maintain separate wallets for savings, bills, or specific expenses. Each wallet holds an independent balance and statement.
          </p>

          {createError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {createError}
            </div>
          )}

          <Input
            label="Wallet label"
            value={label}
            maxLength={50}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Vacation Savings, Rent Fund"
            hint="A descriptive title for your wallet (1–50 characters)"
            required
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleCloseCreateModal}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={creating}
              loadingText="Opening wallet..."
            >
              Open wallet
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Wallet Modal */}
      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={handleCloseRenameModal}
        title={`Rename wallet: ${renameTarget?.wallet_no}`}
      >
        <form onSubmit={handleRenameWallet} className="space-y-4">
          {renameError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {renameError}
            </div>
          )}

          <Input
            label="Wallet label"
            value={renameLabel}
            maxLength={50}
            onChange={(e) => setRenameLabel(e.target.value)}
            placeholder="e.g. Primary Wallet, Savings"
            hint="1 to 50 characters"
            required
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleCloseRenameModal}
              disabled={renaming}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={renaming}
              loadingText="Saving..."
            >
              Save label
            </Button>
          </div>
        </form>
      </Modal>

      {/* Move Money Between Own Wallets Modal */}
      <Modal
        isOpen={moveOpen}
        onClose={handleCloseMoveModal}
        title="Move money between my wallets"
      >
        <form onSubmit={handleMoveMoney} className="space-y-4">
          <div className="p-3 rounded-[6px] bg-surface-subtle border border-border text-12 text-text-muted flex items-center justify-between">
            <span>Own-wallet transfers move funds instantly with no service charge.</span>
            <span className="font-semibold text-success shrink-0 ml-2">Fee: ৳ 0.00</span>
          </div>

          {moveError && (
            <div className="p-3 rounded-[6px] bg-danger-bg text-12 text-danger">
              {moveError}
            </div>
          )}

          <Select
            label="From wallet"
            value={moveFromId}
            onChange={(e) => {
              const nextFrom = e.target.value;
              moveIdempotencyKeyRef.current = crypto.randomUUID();
              setMoveFromId(nextFrom);
              if (nextFrom === moveToId) {
                const fallbackTo = activeWallets.find((w) => String(w.wallet_id) !== nextFrom);
                setMoveToId(fallbackTo ? String(fallbackTo.wallet_id) : '');
              }
            }}
            required
          >
            {activeWallets.map((w) => (
              <option key={w.wallet_id} value={String(w.wallet_id)}>
                {w.label} ({w.wallet_no}) — {formatMoney(w.balance)}
              </option>
            ))}
          </Select>

          <Select
            label="To wallet"
            value={moveToId}
            onChange={(e) => {
              moveIdempotencyKeyRef.current = crypto.randomUUID();
              setMoveToId(e.target.value);
            }}
            required
          >
            {activeWallets
              .filter((w) => String(w.wallet_id) !== moveFromId)
              .map((w) => (
                <option key={w.wallet_id} value={String(w.wallet_id)}>
                  {w.label} ({w.wallet_no}) — {formatMoney(w.balance)}
                </option>
              ))}
          </Select>

          <Input
            label="Amount"
            prefix="৳"
            value={moveAmount}
            onChange={(e) => {
              moveIdempotencyKeyRef.current = crypto.randomUUID();
              setMoveAmount(e.target.value);
            }}
            placeholder="0.00"
            hint="Fee: ৳ 0.00"
            required
          />

          <Textarea
            label="Note (optional)"
            value={moveNote}
            maxLength={255}
            onChange={(e) => {
              moveIdempotencyKeyRef.current = crypto.randomUUID();
              setMoveNote(e.target.value);
            }}
            placeholder="e.g. Monthly savings allocation"
            rows={2}
          />

          <div className="pt-2 flex justify-end gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleCloseMoveModal}
              disabled={moving}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={moving}
              loadingText="Transferring..."
            >
              Confirm transfer
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
