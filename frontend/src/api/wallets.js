import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';
import { me } from './auth';
import { maskName } from '../lib/format';

function adaptWalletSummary(w) {
  if (!w) return w;
  return {
    wallet_id: w.walletId,
    holder_id: w.holderId,
    wallet_no: w.walletNo,
    label: w.label,
    status: w.status,
    wallet_type: w.walletType,
    opened_at: w.openedAt,
    closed_at: w.closedAt ?? null,
    balance: w.balance,
  };
}

export async function listWallets() {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) return [];

    const userWallets = db.wallets.filter((w) => w.user_id === currentUser.user_id);
    return userWallets.map((w) => ({
      ...w,
      balance: db.getWalletBalance(w.wallet_id),
    }));
  }
  const rows = await request('GET', '/wallets');
  return Array.isArray(rows) ? rows.map(adaptWalletSummary) : [];
}

function adaptLimitBand(band, includeUsed = true) {
  if (!band) return null;
  const adapted = {
    max: band.max,
    remaining: band.remaining,
    global_max: band.globalMax ?? null,
    admin_max: band.adminMax ?? null,
    self_max: band.selfMax ?? null,
    ceiling_max: band.ceilingMax ?? band.max,
  };
  if (includeUsed) {
    adapted.used = band.used ?? '0.00';
  }
  return adapted;
}

function adaptWalletDetail(w) {
  if (!w) return w;
  return {
    ...adaptWalletSummary(w),
    user_id: w.userId,
    limits: {
      per_txn: adaptLimitBand(w.limits?.perTxn, false),
      daily: adaptLimitBand(w.limits?.daily, true),
      monthly: adaptLimitBand(w.limits?.monthly, true),
    },
    holder: w.holder
      ? {
          name: w.holder.fullName ?? w.holder.name,
          phone: w.holder.phone,
          kyc_status: w.holder.kycStatus,
        }
      : null,
  };
}

function adaptGlobalLimitTier(tier) {
  if (!tier) return null;
  return {
    per_txn: tier.perTxn,
    daily: tier.daily,
    monthly: tier.monthly,
    updated_at: tier.updatedAt ?? null,
  };
}

export async function getWallet(id) {
  if (USE_MOCK) {
    await delay();
    const walletId = Number(id);
    const wallet = db.wallets.find((w) => w.wallet_id === walletId);
    if (!wallet) {
      const err = new Error('Wallet not found');
      err.code = 'WALLET_NOT_FOUND';
      throw err;
    }
    const balance = db.getWalletBalance(walletId);
    const limits = db.getWalletLimits(walletId);
    const user = db.users.find((u) => u.user_id === wallet.user_id);

    return {
      ...wallet,
      balance,
      limits,
      holder: user ? { name: user.name, phone: user.phone, kyc_status: user.kyc_status } : null,
    };
  }
  const w = await request('GET', `/wallets/${id}`);
  return adaptWalletDetail(w);
}

export async function getGlobalLimits() {
  if (USE_MOCK) {
    await delay();
    return db.getGlobalLimits();
  }
  const data = await request('GET', '/wallets/global-limits');
  return {
    UNVERIFIED: adaptGlobalLimitTier(data?.UNVERIFIED),
    VERIFIED: adaptGlobalLimitTier(data?.VERIFIED),
    REJECTED: adaptGlobalLimitTier(data?.REJECTED),
  };
}

export async function updateSelfLimits(walletId, payload = {}) {
  if (USE_MOCK) {
    await delay();
    db.updateSelfLimits(Number(walletId), {
      per_txn: payload.per_txn !== undefined ? payload.per_txn : payload.perTxn,
      daily: payload.daily,
      monthly: payload.monthly,
    });
    return getWallet(walletId);
  }
  const body = {};
  const perTxn = payload.per_txn !== undefined ? payload.per_txn : payload.perTxn;
  if (perTxn !== undefined) body.perTxn = perTxn;
  if (payload.daily !== undefined) body.daily = payload.daily;
  if (payload.monthly !== undefined) body.monthly = payload.monthly;
  const w = await request('PUT', `/wallets/${walletId}/self-limits`, body);
  return adaptWalletDetail(w);
}

export async function clearSelfLimit(walletId, limitType) {
  if (USE_MOCK) {
    await delay();
    db.clearSelfLimit(Number(walletId), limitType);
    return getWallet(walletId);
  }
  const w = await request('DELETE', `/wallets/${walletId}/self-limits/${encodeURIComponent(limitType)}`);
  return adaptWalletDetail(w);
}

export async function getStatement(id, filters = {}) {
  if (USE_MOCK) {
    await delay();
    return db.getStatement(Number(id), filters);
  }
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.page) params.set('page', filters.page);
  if (filters.pageSize) params.set('pageSize', filters.pageSize);
  const res = await request('GET', `/wallets/${id}/statement?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map((r) => ({
      entry_id: r.entryId,
      transaction_id: r.transactionId,
      posted_at: r.postedAt,
      reference_no: r.referenceNo,
      txn_type: r.txnType,
      description: r.description,
      side: r.side,
      amount: r.amount,
      debit: r.debit,
      credit: r.credit,
      counterparty: r.counterparty,
      running_balance: r.runningBalance,
    })),
  };
}

export async function lookupWallet(walletNo) {
  if (USE_MOCK) {
    await delay(200);
    const cleanNo = String(walletNo).trim();
    const wallet = db.wallets.find((w) => w.wallet_no === cleanNo);
    if (!wallet) {
      const err = new Error('Recipient wallet not found.');
      err.code = 'DESTINATION_NOT_FOUND';
      throw err;
    }
    const user = db.users.find((u) => u.user_id === wallet.user_id);
    const holderName = user ? user.name : 'Unknown';

    return {
      wallet_id: wallet.wallet_id,
      wallet_no: wallet.wallet_no,
      status: wallet.status,
      holder_name: holderName,
      masked_name: maskName(holderName),
    };
  }
  const res = await request('GET', `/wallets/lookup?walletNo=${encodeURIComponent(walletNo)}`);
  return {
    wallet_id: res.walletId,
    wallet_no: res.walletNo,
    status: res.status,
    wallet_type: res.walletType,
    masked_name: res.maskedName,
  };
}

export async function openWallet({ label }) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) throw new Error('Unauthorized');

    const userWallets = db.wallets.filter((w) => w.user_id === currentUser.user_id);
    const newIndex = userWallets.length + 1;
    const walletNo = `${currentUser.phone}-${newIndex}`;

    const newWalletId = db.wallets.length + 1;
    const now = new Date().toISOString();
    const newWallet = {
      wallet_id: newWalletId,
      user_id: currentUser.user_id,
      wallet_no: walletNo,
      label: label || `Wallet ${newIndex}`,
      status: 'ACTIVE',
      wallet_type: 'PERSONAL',
      opened_at: now,
    };
    db.wallets.push(newWallet);

    const newAcctId = db.ledgerAccounts.length + 1;
    db.ledgerAccounts.push({
      ledger_account_id: newAcctId,
      account_kind: 'WALLET',
      wallet_id: newWalletId,
      system_code: null,
      name: `Customer Wallet ${walletNo} (${label || 'Secondary'})`,
      allow_negative: false,
    });

    return {
      ...newWallet,
      balance: '0.00',
    };
  }
  const created = await request('POST', '/wallets', { label });
  return adaptWalletSummary(created);
}

export async function renameWallet(walletId, { label }) {
  if (USE_MOCK) {
    await delay();
    const wallet = db.wallets.find((w) => w.wallet_id === Number(walletId));
    if (!wallet) throw new Error('Wallet not found');
    if (wallet.status === 'CLOSED') {
      throw new Error('Closed wallets cannot be renamed.');
    }
    wallet.label = label;
    return {
      ...wallet,
      balance: db.getWalletBalance(wallet.wallet_id),
    };
  }
  const updated = await request('PATCH', `/wallets/${walletId}`, { label });
  return adaptWalletSummary(updated);
}
