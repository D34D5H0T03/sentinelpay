import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';
import { me } from './auth';
import { toPaisa, fromPaisa, addMoney } from '../lib/money';

function adaptAdminUserSummary(u) {
  return {
    user_id: u.userId,
    phone: u.phone,
    email: u.email,
    status: u.status,
    roles: u.roles || [],
    holder_id: u.holderId ?? null,
    holder_type: u.holderType ?? null,
    name: u.fullName || u.email || u.phone,
    kyc_status: u.kycStatus ?? null,
    created_at: u.createdAt,
    last_login_at: u.lastLoginAt,
  };
}

function adaptAdminWallet(w) {
  return {
    wallet_id: w.walletId,
    holder_id: w.holderId ?? null,
    wallet_no: w.walletNo,
    label: w.label,
    wallet_type: w.walletType,
    status: w.status,
    opened_at: w.openedAt,
    closed_at: w.closedAt ?? null,
    holder_name: w.holderName ?? null,
    holder_phone: w.holderPhone ?? null,
    balance: w.balance,
  };
}

function adaptAdminTransaction(t) {
  return {
    transaction_id: t.transactionId,
    reference_no: t.referenceNo,
    type_code: t.type ?? t.typeCode,
    initiated_by_user_id: t.initiatedByUserId ?? null,
    status: t.status,
    amount: t.amount,
    fee_amount: t.fee ?? t.feeAmount,
    failure_reason: t.failureReason ?? null,
    reversal_of_transaction_id: t.reversalOfTransactionId ?? null,
    reversed_by_transaction_id: t.reversedByTransactionId ?? null,
    source_ref: t.sourceRef ?? '—',
    dest_ref: t.destRef ?? '—',
    note: t.note ?? '',
    created_at: t.createdAt,
    completed_at: t.completedAt ?? null,
  };
}

function adaptAuditLog(log) {
  return {
    audit_id: log.auditId,
    actor_user_id: log.actorUserId,
    actor_phone: log.actorPhone ?? null,
    actor_name: log.actorName || log.actorPhone || 'System',
    action: log.action,
    entity_type: log.entityType,
    entity_id: log.entityId,
    old_values: log.oldValues ?? null,
    new_values: log.newValues ?? null,
    created_at: log.createdAt,
  };
}

function adaptFeeRule(r) {
  return {
    fee_rule_id: r.feeRuleId,
    type_id: r.typeId,
    type_code: r.typeCode,
    min_amount: r.minAmount,
    max_amount: r.maxAmount,
    fee_flat: r.feeFlat,
    fee_percent: r.feePercent,
    effective_from: r.effectiveFrom,
    effective_to: r.effectiveTo ?? null,
  };
}

function adaptRiskRule(r) {
  return {
    rule_id: r.ruleId,
    rule_code: r.ruleCode,
    description: r.description,
    severity: r.severity,
    is_active: Boolean(r.isActive),
    params: r.params || {},
  };
}

function adaptWalletLimit(l) {
  return {
    wallet_id: l.walletId,
    limit_type: l.limitType,
    max_amount: l.maxAmount,
    effective_from: l.effectiveFrom,
    effective_to: l.effectiveTo ?? null,
  };
}

export async function dashboard() {
  if (USE_MOCK) {
    await delay();

    const activeUsers = db.users.filter((u) => u.status === 'ACTIVE').length;
    const openAlerts = db.riskAlerts.filter((a) => a.status === 'OPEN').length;

    const todayStr = new Date().toISOString().slice(0, 10);
    let todayVolumePaisa = 0;
    let todayFeesPaisa = 0;

    // Daily volume for last 14 days
    const dailyVolumeMap = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(5, 10);
      dailyVolumeMap[key] = 0;
    }

    db.transactions.forEach((t) => {
      if (t.status === 'COMPLETED') {
        const txDate = (t.completed_at || t.created_at || '').slice(0, 10);
        const amtPaisa = toPaisa(t.amount);
        const feePaisa = toPaisa(t.fee_amount);

        if (txDate === todayStr) {
          todayVolumePaisa += amtPaisa;
          todayFeesPaisa += feePaisa;
        }

        const chartKey = txDate.slice(5, 10);
        if (dailyVolumeMap[chartKey] !== undefined) {
          dailyVolumeMap[chartKey] += amtPaisa;
        }
      }
    });

    const dailyVolume = Object.entries(dailyVolumeMap).map(([date, paisa]) => ({
      date,
      volume: parseFloat(fromPaisa(paisa)),
    }));

    const tb = db.getTrialBalance();
    const latestAudit = [...db.auditLogs]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 5);

    return {
      stats: {
        active_users: activeUsers,
        today_volume: fromPaisa(todayVolumePaisa),
        today_fees: fromPaisa(todayFeesPaisa),
        open_alerts: openAlerts,
      },
      daily_volume: dailyVolume,
      ledger_balanced: tb.is_balanced,
      trial_balance: tb.trial_balance,
      latest_audit: latestAudit,
    };
  }
  const res = await request('GET', '/admin/dashboard');
  return {
    stats: {
      active_users: res.stats?.activeUsers ?? 0,
      today_volume: res.stats?.todayVolume ?? '0.00',
      today_fees: res.stats?.todayFees ?? '0.00',
      open_alerts: res.stats?.openAlerts ?? 0,
    },
    daily_volume: (res.dailyVolume || []).map((d) => ({
      date: d.date,
      volume: parseFloat(d.totalVolume ?? d.volume ?? 0),
    })),
    ledger_balanced: Boolean(res.ledgerBalanced),
    trial_balance: res.trialBalance ?? '0.00',
    latest_audit: (res.latestAudit || []).map(adaptAuditLog),
  };
}

export async function listUsers(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);

    let list = [...db.users];

    if (filters.role) {
      list = list.filter((u) => u.roles.includes(filters.role));
    }
    if (filters.status) {
      list = list.filter((u) => u.status === filters.status);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(q) ||
          u.phone.includes(q) ||
          (u.email && u.email.toLowerCase().includes(q))
      );
    }

    const total = list.length;
    const items = list.slice((page - 1) * pageSize, page * pageSize);

    return { items, page, pageSize, total };
  }
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const res = await request('GET', `/admin/users?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptAdminUserSummary),
  };
}

export async function getUser(id) {
  if (USE_MOCK) {
    await delay();
    const userId = Number(id);
    const user = db.users.find((u) => u.user_id === userId);
    if (!user) throw new Error('User not found');

    const wallets = db.wallets
      .filter((w) => w.user_id === userId)
      .map((w) => ({
        ...w,
        balance: db.getWalletBalance(w.wallet_id),
      }));

    const userWalletNos = wallets.map((w) => w.wallet_no);
    const txns = db.transactions
      .filter((t) => {
        const detail = db.transferDetails.find((d) => d.transaction_id === t.transaction_id);
        return (
          detail &&
          (userWalletNos.includes(detail.source_ref) ||
            userWalletNos.includes(detail.dest_ref) ||
            t.initiated_by_user_id === userId)
        );
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, 5);

    return {
      ...user,
      wallets,
      recent_transactions: txns,
    };
  }
  const u = await request('GET', `/admin/users/${id}`);
  const holder = u.holder || null;
  return {
    user_id: u.userId,
    phone: u.phone,
    email: u.email,
    status: u.status,
    roles: u.roles || [],
    created_at: u.createdAt,
    last_login_at: u.lastLoginAt,
    holder_id: holder?.holderId ?? null,
    holder_type: holder?.holderType ?? null,
    name: holder?.fullName || u.email || u.phone,
    date_of_birth: holder?.dateOfBirth ?? null,
    address: holder?.address ?? null,
    kyc_status: holder?.kycStatus ?? null,
    agent_profile: u.agentProfile
      ? {
          agent_code: u.agentProfile.agentCode,
          outlet_name: u.agentProfile.outletName,
          district: u.agentProfile.district,
          commission_rate: u.agentProfile.commissionRate,
        }
      : null,
    wallets: (u.wallets || []).map(adaptAdminWallet),
    recent_transactions: (u.recentTransactions || []).map(adaptAdminTransaction),
  };
}

export async function updateUserStatus(id, status) {
  if (USE_MOCK) {
    await delay();
    const user = db.users.find((u) => u.user_id === Number(id));
    if (!user) throw new Error('User not found');

    const oldStatus = user.status;
    user.status = status;

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'UPDATE_USER_STATUS',
      entity_type: 'USER',
      entity_id: user.user_id,
      old_values: { status: oldStatus },
      new_values: { status },
      created_at: new Date().toISOString(),
    });

    return user;
  }
  return request('PATCH', `/admin/users/${id}`, { status });
}

export async function updateUserRoles(id, roles) {
  if (USE_MOCK) {
    await delay();
    const user = db.users.find((u) => u.user_id === Number(id));
    if (!user) throw new Error('User not found');

    const oldRoles = user.roles;
    user.roles = roles;

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'UPDATE_USER_ROLES',
      entity_type: 'USER',
      entity_id: user.user_id,
      old_values: { roles: oldRoles },
      new_values: { roles },
      created_at: new Date().toISOString(),
    });

    return user;
  }
  return request('PUT', `/admin/users/${id}/roles`, { roles });
}

export async function createStaff(payload) {
  if (USE_MOCK) {
    await delay();
    const existing = db.users.find((u) => u.phone === payload.phone);
    if (existing) throw new Error('User with this phone number already exists.');

    const newUserId = db.users.length + 1;
    const now = new Date().toISOString();
    const newUser = {
      user_id: newUserId,
      phone: payload.phone,
      email: payload.email,
      name: payload.name,
      roles: payload.roles || ['FRAUD_ANALYST'],
      status: 'ACTIVE',
      created_at: now,
      last_login_at: null,
    };
    db.users.push(newUser);

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'CREATE_STAFF_USER',
      entity_type: 'USER',
      entity_id: newUserId,
      old_values: null,
      new_values: { phone: payload.phone, name: payload.name, roles: payload.roles },
      created_at: now,
    });

    return newUser;
  }
  const created = await request('POST', '/admin/users', {
    phone: payload.phone,
    email: payload.email || null,
    password: payload.password,
    roles: payload.roles,
  });
  return adaptAdminUserSummary(created);
}

function adaptAdminHolder(h) {
  return {
    holder_id: h.holderId,
    user_id: h.userId,
    holder_type: h.holderType,
    name: h.fullName,
    date_of_birth: h.dateOfBirth,
    address: h.address,
    kyc_status: h.kycStatus,
    phone: h.phone,
    email: h.email,
    user_status: h.userStatus,
    created_at: h.createdAt,
  };
}

export async function listHolders(filters = {}) {
  if (USE_MOCK) {
    await delay();
    let list = db.users
      .filter((u) => u.roles.includes('CUSTOMER') || u.roles.includes('AGENT'))
      .map((u) => ({
        holder_id: u.user_id,
        user_id: u.user_id,
        holder_type: u.roles.includes('AGENT') ? 'AGENT' : 'CUSTOMER',
        name: u.name,
        date_of_birth: u.date_of_birth || '—',
        address: u.address || '—',
        kyc_status: u.kyc_status || 'UNVERIFIED',
        phone: u.phone,
        email: u.email,
        user_status: u.status,
        created_at: u.created_at,
      }));
    if (filters.kycStatus) {
      list = list.filter((h) => h.kyc_status === filters.kycStatus);
    }
    if (filters.holderType) {
      list = list.filter((h) => h.holder_type === filters.holderType);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (h) =>
          h.name?.toLowerCase().includes(q) ||
          h.phone?.includes(q) ||
          h.email?.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => b.holder_id - a.holder_id);
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 10;
    const total = list.length;
    return {
      items: list.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total,
    };
  }
  const params = new URLSearchParams();
  if (filters.kycStatus) params.set('kycStatus', filters.kycStatus);
  if (filters.holderType) params.set('holderType', filters.holderType);
  if (filters.search) params.set('search', filters.search);
  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  const res = await request('GET', `/admin/holders?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptAdminHolder),
  };
}

export async function updateKyc(holderId, status) {
  if (USE_MOCK) {
    await delay();
    const user = db.users.find((u) => u.user_id === Number(holderId));
    if (!user) throw new Error('User not found');

    const oldKyc = user.kyc_status;
    user.kyc_status = status;

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: status === 'VERIFIED' ? 'KYC_APPROVE' : 'KYC_REJECT',
      entity_type: 'ACCOUNT_HOLDER',
      entity_id: user.user_id,
      old_values: { kyc_status: oldKyc },
      new_values: { kyc_status: status },
      created_at: new Date().toISOString(),
    });

    return user;
  }
  return request('PATCH', `/admin/holders/${holderId}/kyc`, { kycStatus: status });
}

export async function listAgents() {
  if (USE_MOCK) {
    await delay();
    const agents = db.users.filter((u) => u.roles.includes('AGENT'));
    return agents.map((a) => {
      const floatWallet = db.wallets.find((w) => w.user_id === a.user_id && w.wallet_type === 'AGENT_FLOAT');
      return {
        ...a,
        wallet_no: floatWallet ? floatWallet.wallet_no : a.agent_profile?.agent_code,
        wallet_status: floatWallet ? floatWallet.status : 'ACTIVE',
        balance: floatWallet ? db.getWalletBalance(floatWallet.wallet_id) : '0.00',
      };
    });
  }
  const rows = await request('GET', '/admin/agents');
  return (Array.isArray(rows) ? rows : []).map((a) => ({
    holder_id: a.holderId,
    user_id: a.userId,
    phone: a.phone,
    email: a.email,
    status: a.status,
    name: a.fullName,
    kyc_status: a.kycStatus,
    agent_profile: a.agentProfile
      ? {
          agent_code: a.agentProfile.agentCode,
          outlet_name: a.agentProfile.outletName,
          district: a.agentProfile.district,
          commission_rate: a.agentProfile.commissionRate,
        }
      : null,
    wallet_id: a.walletId,
    wallet_no: a.walletNo,
    wallet_status: a.walletStatus,
    balance: a.balance,
  }));
}

export async function createAgent(payload) {
  if (USE_MOCK) {
    await delay();
    const newUserId = db.users.length + 1;
    const now = new Date().toISOString();
    const newAgent = {
      user_id: newUserId,
      phone: payload.phone,
      email: payload.email || null,
      name: payload.name,
      roles: ['AGENT'],
      status: 'ACTIVE',
      date_of_birth: payload.date_of_birth || '1990-01-01',
      address: payload.district || 'Dhaka',
      kyc_status: 'VERIFIED',
      agent_profile: {
        agent_code: payload.agent_code,
        outlet_name: payload.outlet_name,
        district: payload.district,
        commission_rate: parseFloat(payload.commission_rate) || 0.0040,
      },
      created_at: now,
      last_login_at: null,
    };
    db.users.push(newAgent);

    // Create float wallet
    const newWalletId = db.wallets.length + 1;
    const newWallet = {
      wallet_id: newWalletId,
      user_id: newUserId,
      wallet_no: payload.agent_code,
      label: 'Float',
      status: 'ACTIVE',
      wallet_type: 'AGENT_FLOAT',
      opened_at: now,
    };
    db.wallets.push(newWallet);

    const newAcctId = db.ledgerAccounts.length + 1;
    db.ledgerAccounts.push({
      ledger_account_id: newAcctId,
      account_kind: 'WALLET',
      wallet_id: newWalletId,
      system_code: null,
      name: `Agent Float Wallet ${payload.agent_code}`,
      allow_negative: false,
    });

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'CREATE_AGENT',
      entity_type: 'AGENT_PROFILE',
      entity_id: newUserId,
      old_values: null,
      new_values: { agent_code: payload.agent_code, outlet: payload.outlet_name },
      created_at: now,
    });

    return newAgent;
  }
  return request('POST', '/admin/agents', {
    fullName: payload.fullName ?? payload.name,
    phone: payload.phone,
    email: payload.email || null,
    dateOfBirth: payload.dateOfBirth ?? payload.date_of_birth,
    address: payload.address,
    password: payload.password,
    agentCode: payload.agentCode ?? payload.agent_code,
    outletName: payload.outletName ?? payload.outlet_name,
    district: payload.district,
    commissionRate: payload.commissionRate ?? payload.commission_rate,
  });
}

export async function updateAgent(holderId, payload) {
  if (USE_MOCK) {
    await delay();
    const user = db.users.find((u) => u.user_id === Number(holderId));
    if (!user) throw new Error('Agent not found');
    const oldProfile = { ...(user.agent_profile || {}) };
    user.agent_profile = {
      ...oldProfile,
      ...(payload.outletName !== undefined ? { outlet_name: payload.outletName } : {}),
      ...(payload.district !== undefined ? { district: payload.district } : {}),
      ...(payload.commissionRate !== undefined ? { commission_rate: payload.commissionRate } : {}),
    };
    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'UPDATE_AGENT_PROFILE',
      entity_type: 'AGENT',
      entity_id: Number(holderId),
      old_values: oldProfile,
      new_values: user.agent_profile,
      created_at: new Date().toISOString(),
    });
    return user;
  }
  const body = {};
  if (payload.outletName !== undefined) body.outletName = payload.outletName;
  if (payload.district !== undefined) body.district = payload.district;
  if (payload.commissionRate !== undefined) body.commissionRate = payload.commissionRate;
  return request('PATCH', `/admin/agents/${holderId}`, body);
}

export async function loadFloat({ agentWalletNo, amount, idempotencyKey }) {
  if (USE_MOCK) {
    await delay();
    const wallet = db.wallets.find((w) => w.wallet_no === agentWalletNo);
    if (!wallet) throw new Error('Agent wallet not found');

    const txn = db.postTransferInternal({
      typeCode: 'FLOAT_LOAD',
      userId: 1,
      sourceRef: 'SETTLEMENT',
      destRef: agentWalletNo,
      amount,
      fee: '0.00',
      note: 'Admin float allocation',
    });

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'FLOAT_LOAD',
      entity_type: 'WALLET',
      entity_id: wallet.wallet_id,
      old_values: null,
      new_values: { amount, dest: agentWalletNo },
      created_at: new Date().toISOString(),
    });

    return txn;
  }
  const res = await request('POST', '/admin/float-load', {
    agentWalletNo,
    amount: String(amount).trim(),
    idempotencyKey: idempotencyKey || crypto.randomUUID(),
  });
  return adaptAdminTransaction(res);
}

export async function listWallets(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);

    let list = db.wallets.map((w) => {
      const user = db.users.find((u) => u.user_id === w.user_id);
      return {
        ...w,
        holder_name: user ? user.name : 'Unknown',
        holder_phone: user ? user.phone : '—',
        balance: db.getWalletBalance(w.wallet_id),
      };
    });

    if (filters.status) {
      list = list.filter((w) => w.status === filters.status);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (w) =>
          w.wallet_no.toLowerCase().includes(q) ||
          w.label.toLowerCase().includes(q) ||
          w.holder_name.toLowerCase().includes(q) ||
          w.holder_phone.includes(q)
      );
    }

    const total = list.length;
    const items = list.slice((page - 1) * pageSize, page * pageSize);

    return { items, page, pageSize, total };
  }
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const res = await request('GET', `/admin/wallets?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptAdminWallet),
  };
}

export async function setWalletStatus(id, status) {
  if (USE_MOCK) {
    await delay();
    const wallet = db.wallets.find((w) => w.wallet_id === Number(id));
    if (!wallet) throw new Error('Wallet not found');

    const oldStatus = wallet.status;
    wallet.status = status;

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: status === 'FROZEN' ? 'WALLET_FREEZE' : status === 'ACTIVE' ? 'WALLET_UNFREEZE' : 'WALLET_CLOSE',
      entity_type: 'WALLET',
      entity_id: wallet.wallet_id,
      old_values: { status: oldStatus },
      new_values: { status },
      created_at: new Date().toISOString(),
    });

    return wallet;
  }
  return request('PATCH', `/admin/wallets/${id}/status`, { status });
}

export async function listLimits(walletId) {
  if (USE_MOCK) {
    await delay();
    return db.walletLimits.filter((l) => l.wallet_id === Number(walletId));
  }
  const rows = await request('GET', `/admin/wallets/${walletId}/limits`);
  return Array.isArray(rows) ? rows.map(adaptWalletLimit) : [];
}

export async function addLimit(walletId, payload) {
  if (USE_MOCK) {
    await delay();
    const newLimit = {
      wallet_id: Number(walletId),
      limit_type: payload.limit_type,
      max_amount: payload.max_amount,
      effective_from: payload.effective_from || new Date().toISOString().slice(0, 10),
      effective_to: payload.effective_to || null,
    };
    db.walletLimits.push(newLimit);

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'ADD_LIMIT',
      entity_type: 'WALLET_LIMIT',
      entity_id: Number(walletId),
      old_values: null,
      new_values: newLimit,
      created_at: new Date().toISOString(),
    });

    return newLimit;
  }
  const body = {
    limitType: payload.limitType ?? payload.limit_type,
    maxAmount: String(payload.maxAmount ?? payload.max_amount).trim(),
    effectiveFrom: payload.effectiveFrom ?? payload.effective_from,
  };
  const effectiveTo = payload.effectiveTo ?? payload.effective_to;
  if (effectiveTo) {
    body.effectiveTo = effectiveTo;
  }
  const created = await request('POST', `/admin/wallets/${walletId}/limits`, body);
  return adaptWalletLimit(created);
}

export async function endLimit(walletId, type, from, effectiveTo) {
  if (USE_MOCK) {
    await delay();
    const limit = db.walletLimits.find(
      (l) => l.wallet_id === Number(walletId) && l.limit_type === type && l.effective_from === from
    );
    if (limit) {
      limit.effective_to = effectiveTo || new Date().toISOString().slice(0, 10);
    }
    return { success: true };
  }
  const body = {
    limitType: type,
    effectiveFrom: from,
  };
  if (effectiveTo) {
    body.effectiveTo = effectiveTo;
  }
  const updated = await request('PATCH', `/admin/wallets/${walletId}/limits`, body);
  return adaptWalletLimit(updated);
}

export async function deleteLimit(walletId, type, from) {
  if (USE_MOCK) {
    await delay();
    const idx = db.walletLimits.findIndex(
      (l) => l.wallet_id === Number(walletId) && l.limit_type === type && l.effective_from === from
    );
    if (idx !== -1) {
      db.walletLimits.splice(idx, 1);
    }
    return { deleted: true };
  }
  return request('DELETE', `/admin/wallets/${walletId}/limits/${encodeURIComponent(type)}/${encodeURIComponent(from)}`);
}

function adaptGlobalTier(tier) {
  if (!tier) return null;
  return {
    per_txn: tier.perTxn,
    daily: tier.daily,
    monthly: tier.monthly,
    updated_at: tier.updatedAt ?? null,
  };
}

export async function getGlobalLimits() {
  if (USE_MOCK) {
    await delay();
    return db.getGlobalLimits();
  }
  const data = await request('GET', '/admin/global-limits');
  return {
    UNVERIFIED: adaptGlobalTier(data?.UNVERIFIED),
    VERIFIED: adaptGlobalTier(data?.VERIFIED),
    REJECTED: adaptGlobalTier(data?.REJECTED),
  };
}

export async function updateGlobalLimits(kycStatus, payload) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    return db.updateGlobalLimits(
      kycStatus,
      {
        per_txn: payload.per_txn ?? payload.perTxn,
        daily: payload.daily,
        monthly: payload.monthly,
      },
      currentUser?.user_id || 1
    );
  }
  const updated = await request('PUT', `/admin/global-limits/${encodeURIComponent(kycStatus)}`, {
    perTxn: String(payload.perTxn ?? payload.per_txn).trim(),
    daily: String(payload.daily).trim(),
    monthly: String(payload.monthly).trim(),
  });
  return {
    kyc_status: updated.kycStatus,
    per_txn: updated.perTxn,
    daily: updated.daily,
    monthly: updated.monthly,
    updated_at: updated.updatedAt ?? null,
  };
}

export async function listFeeRules() {
  if (USE_MOCK) {
    await delay();
    return [...db.feeRules];
  }
  const rows = await request('GET', '/admin/fee-rules');
  return Array.isArray(rows) ? rows.map(adaptFeeRule) : [];
}

export async function createFeeRule(payload) {
  if (USE_MOCK) {
    await delay();
    const newId = db.feeRules.length + 1;
    const rule = {
      fee_rule_id: newId,
      type_code: payload.type_code,
      min_amount: payload.min_amount,
      max_amount: payload.max_amount,
      fee_flat: payload.fee_flat || '0.00',
      fee_percent: parseFloat(payload.fee_percent) || 0,
      effective_from: payload.effective_from,
      effective_to: payload.effective_to || null,
    };
    db.feeRules.push(rule);
    return rule;
  }
  const created = await request('POST', '/admin/fee-rules', {
    typeCode: payload.typeCode ?? payload.type_code,
    minAmount: String(payload.minAmount ?? payload.min_amount).trim(),
    maxAmount: String(payload.maxAmount ?? payload.max_amount).trim(),
    feeFlat: String(payload.feeFlat ?? payload.fee_flat).trim(),
    feePercent: String(payload.feePercent ?? payload.fee_percent).trim(),
    effectiveFrom: payload.effectiveFrom ?? payload.effective_from,
    effectiveTo: (payload.effectiveTo ?? payload.effective_to) || null,
  });
  return adaptFeeRule(created);
}

export async function updateFeeRule(id, payload) {
  if (USE_MOCK) {
    await delay();
    const rule = db.feeRules.find((r) => r.fee_rule_id === Number(id));
    if (!rule) throw new Error('Fee rule not found');
    Object.assign(rule, payload);
    return rule;
  }
  const updated = await request('PATCH', `/admin/fee-rules/${id}`, {
    typeCode: payload.typeCode ?? payload.type_code,
    minAmount: String(payload.minAmount ?? payload.min_amount).trim(),
    maxAmount: String(payload.maxAmount ?? payload.max_amount).trim(),
    feeFlat: String(payload.feeFlat ?? payload.fee_flat).trim(),
    feePercent: String(payload.feePercent ?? payload.fee_percent).trim(),
    effectiveFrom: payload.effectiveFrom ?? payload.effective_from,
    effectiveTo: (payload.effectiveTo ?? payload.effective_to) || null,
  });
  return adaptFeeRule(updated);
}

export async function deleteFeeRule(id) {
  if (USE_MOCK) {
    await delay();
    const idx = db.feeRules.findIndex((r) => r.fee_rule_id === Number(id));
    if (idx !== -1) db.feeRules.splice(idx, 1);
    return { success: true };
  }
  return request('DELETE', `/admin/fee-rules/${id}`);
}

export async function listRiskRules() {
  if (USE_MOCK) {
    await delay();
    return [...db.riskRules];
  }
  const rows = await request('GET', '/risk-rules');
  return Array.isArray(rows) ? rows.map(adaptRiskRule) : [];
}

export async function updateRiskRule(id, payload) {
  if (USE_MOCK) {
    await delay();
    const rule = db.riskRules.find((r) => r.rule_id === Number(id));
    if (!rule) throw new Error('Risk rule not found');
    if (payload.is_active !== undefined) rule.is_active = payload.is_active;
    if (payload.severity) rule.severity = payload.severity;
    return rule;
  }
  const body = {};
  const isActive = payload.isActive ?? payload.is_active;
  if (isActive !== undefined) body.isActive = Boolean(isActive);
  if (payload.severity !== undefined) body.severity = payload.severity;
  const updated = await request('PATCH', `/risk-rules/${id}`, body);
  return adaptRiskRule(updated);
}

export async function getRiskParams(id) {
  if (USE_MOCK) {
    await delay();
    const rule = db.riskRules.find((r) => r.rule_id === Number(id));
    return rule ? rule.params : {};
  }
  return request('GET', `/risk-rules/${id}/params`);
}

export async function saveRiskParams(id, params) {
  if (USE_MOCK) {
    await delay();
    const rule = db.riskRules.find((r) => r.rule_id === Number(id));
    if (!rule) throw new Error('Risk rule not found');
    const oldParams = { ...rule.params };
    rule.params = { ...rule.params, ...params };

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: 1,
      actor_name: 'Tariqul Islam',
      action: 'SAVE_RISK_PARAMS',
      entity_type: 'RISK_RULE',
      entity_id: rule.rule_id,
      old_values: oldParams,
      new_values: params,
      created_at: new Date().toISOString(),
    });

    return rule.params;
  }
  return request('PUT', `/risk-rules/${id}/params`, { params });
}

export async function listAllTransactions(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);

    let txns = [...db.transactions];

    if (filters.status) txns = txns.filter((t) => t.status === filters.status);
    if (filters.type) txns = txns.filter((t) => t.type_code === filters.type);
    if (filters.from) txns = txns.filter((t) => (t.completed_at || t.created_at).slice(0, 10) >= filters.from);
    if (filters.to) txns = txns.filter((t) => (t.completed_at || t.created_at).slice(0, 10) <= filters.to);

    if (filters.search) {
      const q = filters.search.toLowerCase();
      txns = txns.filter((t) => {
        const d = db.transferDetails.find((td) => td.transaction_id === t.transaction_id);
        return (
          t.reference_no.toLowerCase().includes(q) ||
          (d && (d.source_ref.toLowerCase().includes(q) || d.dest_ref.toLowerCase().includes(q)))
        );
      });
    }

    txns.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const total = txns.length;
    const items = txns.slice((page - 1) * pageSize, page * pageSize).map((t) => {
      const d = db.transferDetails.find((td) => td.transaction_id === t.transaction_id);
      return {
        ...t,
        source_ref: d ? d.source_ref : '—',
        dest_ref: d ? d.dest_ref : '—',
        note: d ? d.note : '',
      };
    });

    return { items, page, pageSize, total };
  }
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const res = await request('GET', `/admin/transactions?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptAdminTransaction),
  };
}

export async function reverseTransaction(id, { reason }) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    const txn = db.transactions.find((t) => t.transaction_id === Number(id));
    if (!txn) throw new Error('Transaction not found');
    if (txn.status !== 'COMPLETED') {
      throw new Error('Only completed transactions may be reversed.');
    }
    if (txn.reversal_of_transaction_id) {
      const err = new Error('This transaction has already been reversed.');
      err.code = 'TRANSACTION_ALREADY_REVERSED';
      throw err;
    }

    const reversal = db.reverseTransactionInternal(
      txn.transaction_id,
      reason,
      new Date().toISOString(),
      currentUser ? currentUser.user_id : 1
    );

    db.auditLogs.push({
      audit_id: db.nextAuditId++,
      actor_user_id: currentUser ? currentUser.user_id : 1,
      actor_name: currentUser ? currentUser.name : 'Administrator',
      action: 'REVERSE_TRANSACTION',
      entity_type: 'TRANSACTION',
      entity_id: txn.transaction_id,
      old_values: { status: 'COMPLETED' },
      new_values: { status: 'REVERSED', reversal_id: reversal.transaction_id, reason },
      created_at: new Date().toISOString(),
    });

    return reversal;
  }
  const res = await request('POST', `/admin/transactions/${id}/reverse`, { reason });
  return {
    transaction_id: res.reversalTransactionId,
    reference_no: res.referenceNo,
    original_transaction_id: res.originalTransactionId,
    original_status: res.originalStatus,
    amount: res.amount,
    fee_refunded: res.feeRefunded,
    created_at: res.createdAt,
  };
}

export async function ledgerAccounts() {
  if (USE_MOCK) {
    await delay();
    return db.ledgerAccounts.map((a) => ({
      ...a,
      wallet_no: db.getWalletNoForAccount(a),
      balance: db.getAccountBalance(a.ledger_account_id),
    }));
  }
  const rows = await request('GET', '/ledger/accounts');
  return (Array.isArray(rows) ? rows : []).map((a) => ({
    ledger_account_id: a.ledgerAccountId,
    account_kind: a.accountKind,
    wallet_id: a.walletId,
    system_code: a.systemCode,
    name: a.name,
    wallet_no: a.walletNo,
    allow_negative: Boolean(a.allowNegative),
    balance: a.balance,
  }));
}

export async function trialBalance() {
  if (USE_MOCK) {
    await delay();
    return db.getTrialBalance();
  }
  const res = await request('GET', '/ledger/trial-balance');
  return {
    accounts: (res.accounts || []).map((a) => ({
      ledger_account_id: a.ledgerAccountId,
      account_kind: a.accountKind,
      wallet_id: a.walletId,
      system_code: a.systemCode,
      name: a.name,
      wallet_no: a.walletNo,
      allow_negative: Boolean(a.allowNegative),
      balance: a.balance,
    })),
    trial_balance: res.trialBalance,
    is_balanced: Boolean(res.isBalanced),
  };
}

export async function getJournal(reference) {
  if (USE_MOCK) {
    await delay();
    return db.getJournalByReference(reference);
  }
  const j = await request('GET', `/ledger/journals/${encodeURIComponent(reference)}`);
  return {
    journal_id: j.journalId,
    transaction_id: j.transactionId,
    reference_no: j.referenceNo,
    type_code: j.typeCode,
    status: j.status,
    posted_at: j.postedAt,
    description: j.description,
    total_debit: j.totalDebit,
    total_credit: j.totalCredit,
    is_balanced: Boolean(j.isBalanced),
    entries: (j.entries || []).map((e) => ({
      entry_id: e.entryId,
      ledger_account_id: e.ledgerAccountId,
      account_kind: e.accountKind,
      account_name: e.accountName,
      account_ref: e.accountRef,
      side: e.side,
      amount: e.amount,
      debit: e.debit,
      credit: e.credit,
      created_at: e.createdAt,
    })),
  };
}

export async function auditLogs(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);

    let logs = [...db.auditLogs];

    if (filters.action) {
      logs = logs.filter((l) => l.action === filters.action);
    }
    if (filters.entity_type) {
      logs = logs.filter((l) => l.entity_type === filters.entity_type);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      logs = logs.filter(
        (l) =>
          l.action.toLowerCase().includes(q) ||
          l.entity_type.toLowerCase().includes(q) ||
          l.actor_name.toLowerCase().includes(q)
      );
    }

    logs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const total = logs.length;
    const items = logs.slice((page - 1) * pageSize, page * pageSize);

    return { items, page, pageSize, total };
  }
  const params = new URLSearchParams();
  const mappedFilters = {
    action: filters.action,
    entityType: filters.entityType ?? filters.entity_type,
    entityId: filters.entityId ?? filters.entity_id,
    actorUserId: filters.actorUserId ?? filters.actor_user_id,
    from: filters.from,
    to: filters.to,
    search: filters.search,
    page: filters.page,
    pageSize: filters.pageSize,
  };
  Object.entries(mappedFilters).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, v);
  });
  const res = await request('GET', `/audit-logs?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptAuditLog),
  };
}
