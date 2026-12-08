import { USE_MOCK } from './config';
import { request } from './http';
import { db } from '../mock/db';
import { delay } from '../mock/delay';
import { me } from './auth';

function adaptSupportRequest(r) {
  if (!r) return r;
  return {
    request_id: r.requestId,
    request_no: r.requestNo,
    requester_user_id: r.requesterUserId,
    requester_name: r.requesterName ?? null,
    requester_phone: r.requesterPhone ?? null,
    holder_id: r.holderId,
    holder_kyc_status: r.holderKycStatus ?? null,
    request_type: r.requestType,
    status: r.status,
    wallet_id: r.walletId ?? null,
    wallet_no: r.walletNo ?? null,
    wallet_label: r.walletLabel ?? null,
    wallet_status: r.walletStatus ?? null,
    transaction_id: r.transactionId ?? null,
    transaction_ref: r.transactionRef ?? null,
    transaction_status: r.transactionStatus ?? null,
    transaction_amount: r.transactionAmount ?? null,
    limit_type: r.limitType ?? null,
    requested_amount: r.requestedAmount ?? null,
    reason: r.reason,
    reviewed_by_user_id: r.reviewedByUserId ?? null,
    reviewer_name: r.reviewerName ?? null,
    resolution_note: r.resolutionNote ?? null,
    linked_case_id: r.linkedCaseId ?? null,
    linked_case_no: r.linkedCaseNo ?? null,
    linked_reversal_txn_id: r.linkedReversalTxnId ?? null,
    linked_reversal_ref: r.linkedReversalRef ?? null,
    created_at: r.createdAt,
    resolved_at: r.resolvedAt ?? null,
  };
}

export async function listMyRequests(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) return { items: [], page: 1, pageSize: 10, total: 0 };

    let list = db.supportRequests.filter(
      (r) => r.requester_user_id === currentUser.user_id
    );
    if (filters.status) {
      list = list.filter((r) => r.status === filters.status);
    }
    if (filters.request_type || filters.requestType) {
      const rt = filters.requestType ?? filters.request_type;
      list = list.filter((r) => r.request_type === rt);
    }
    list = [...list].sort((a, b) => b.request_id - a.request_id);
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);
    return {
      items: list.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: list.length,
    };
  }

  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  const rt = filters.requestType ?? filters.request_type;
  if (rt) params.set('requestType', rt);
  if (filters.page) params.set('page', filters.page);
  if (filters.pageSize) params.set('pageSize', filters.pageSize);

  const res = await request('GET', `/support-requests?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptSupportRequest),
  };
}

export async function createRequest(payload) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    if (!currentUser) throw new Error('Unauthorized');

    const requestId = db.nextSupportRequestId++;
    const year = new Date().getFullYear();
    const requestType = payload.requestType ?? payload.request_type;
    const walletId = payload.walletId ?? payload.wallet_id ?? null;
    const transactionId = payload.transactionId ?? payload.transaction_id ?? null;
    const wallet = walletId
      ? db.wallets.find((w) => w.wallet_id === Number(walletId))
      : null;
    const txn = transactionId
      ? db.transactions.find((t) => t.transaction_id === Number(transactionId))
      : null;

    const record = {
      request_id: requestId,
      request_no: `SR-${year}-${String(requestId).padStart(4, '0')}`,
      requester_user_id: currentUser.user_id,
      requester_name: currentUser.name,
      requester_phone: currentUser.phone,
      holder_id: currentUser.user_id,
      holder_kyc_status: currentUser.kyc_status,
      request_type: requestType,
      status: 'OPEN',
      wallet_id: wallet ? wallet.wallet_id : null,
      wallet_no: wallet ? wallet.wallet_no : null,
      wallet_label: wallet ? wallet.label : null,
      wallet_status: wallet ? wallet.status : null,
      transaction_id: txn ? txn.transaction_id : null,
      transaction_ref: txn ? txn.reference_no : null,
      transaction_status: txn ? txn.status : null,
      transaction_amount: txn ? txn.amount : null,
      limit_type: payload.limitType ?? payload.limit_type ?? null,
      requested_amount: payload.requestedAmount ?? payload.requested_amount ?? null,
      reason: String(payload.reason || '').trim(),
      reviewed_by_user_id: null,
      reviewer_name: null,
      resolution_note: null,
      linked_case_id: null,
      linked_case_no: null,
      linked_reversal_txn_id: null,
      linked_reversal_ref: null,
      created_at: new Date().toISOString(),
      resolved_at: null,
    };

    db.supportRequests.push(record);
    return record;
  }

  const body = {
    requestType: payload.requestType ?? payload.request_type,
    reason: String(payload.reason || '').trim(),
  };
  const walletId = payload.walletId ?? payload.wallet_id;
  const transactionId = payload.transactionId ?? payload.transaction_id;
  const limitType = payload.limitType ?? payload.limit_type;
  const requestedAmount = payload.requestedAmount ?? payload.requested_amount;

  if (walletId) body.walletId = Number(walletId);
  if (transactionId) body.transactionId = Number(transactionId);
  if (limitType) body.limitType = limitType;
  if (requestedAmount) body.requestedAmount = String(requestedAmount).trim();

  const created = await request('POST', '/support-requests', body);
  return adaptSupportRequest(created);
}

export async function cancelRequest(requestId) {
  if (USE_MOCK) {
    await delay();
    const row = db.supportRequests.find((r) => r.request_id === Number(requestId));
    if (!row || row.status !== 'OPEN') {
      throw new Error('Only OPEN support requests can be cancelled.');
    }
    row.status = 'CANCELLED';
    row.resolved_at = new Date().toISOString();
    return row;
  }
  const updated = await request('PATCH', `/support-requests/${requestId}/cancel`);
  return adaptSupportRequest(updated);
}

export async function listQueue(filters = {}) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    const isAdmin = currentUser?.roles?.includes('ADMIN');
    let list = [...db.supportRequests];
    if (!isAdmin) {
      list = list.filter((r) => r.request_type === 'FRAUD_CHECK');
    }
    if (filters.status) {
      list = list.filter((r) => r.status === filters.status);
    }
    const rt = filters.requestType ?? filters.request_type;
    if (rt) {
      list = list.filter((r) => r.request_type === rt);
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      list = list.filter(
        (r) =>
          r.request_no.toLowerCase().includes(q) ||
          (r.requester_phone || '').toLowerCase().includes(q) ||
          (r.requester_name || '').toLowerCase().includes(q) ||
          (r.wallet_no || '').toLowerCase().includes(q) ||
          (r.transaction_ref || '').toLowerCase().includes(q)
      );
    }
    const page = Number(filters.page || 1);
    const pageSize = Number(filters.pageSize || 10);
    return {
      items: list.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: list.length,
    };
  }

  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  const rt = filters.requestType ?? filters.request_type;
  if (rt) params.set('requestType', rt);
  if (filters.search) params.set('search', filters.search);
  if (filters.page) params.set('page', filters.page);
  if (filters.pageSize) params.set('pageSize', filters.pageSize);

  const res = await request('GET', `/support-requests/queue?${params.toString()}`);
  return {
    ...res,
    items: (res.items || []).map(adaptSupportRequest),
  };
}

export async function resolveRequest(requestId, payload) {
  if (USE_MOCK) {
    await delay();
    const currentUser = await me();
    const row = db.supportRequests.find((r) => r.request_id === Number(requestId));
    if (!row || row.status !== 'OPEN') {
      throw new Error('This support request is no longer open.');
    }
    row.status = payload.decision;
    row.reviewed_by_user_id = currentUser?.user_id || 1;
    row.reviewer_name = currentUser?.name || 'Admin';
    row.resolution_note = payload.resolutionNote;
    row.resolved_at = new Date().toISOString();

    if (payload.decision === 'APPROVED' && payload.executeAction !== false) {
      if (row.request_type === 'KYC_REVIEW') {
        const u = db.users.find((x) => x.user_id === row.requester_user_id);
        if (u) u.kyc_status = 'VERIFIED';
      } else if (row.request_type === 'WALLET_UNFREEZE' && row.wallet_id) {
        const w = db.wallets.find((x) => x.wallet_id === row.wallet_id);
        if (w) w.status = 'ACTIVE';
      } else if (row.request_type === 'LIMIT_INCREASE' && row.wallet_id) {
        db.walletLimits.push({
          wallet_id: row.wallet_id,
          limit_type: row.limit_type,
          max_amount: row.requested_amount,
          effective_from: new Date().toISOString().slice(0, 10),
          effective_to: payload.effectiveTo || null,
        });
      }
    }
    return row;
  }

  const body = {
    decision: payload.decision,
    resolutionNote: String(payload.resolutionNote || '').trim(),
    executeAction: payload.executeAction !== false,
  };
  if (payload.effectiveTo) {
    body.effectiveTo = payload.effectiveTo;
  }

  const updated = await request('PATCH', `/support-requests/${requestId}/resolve`, body);
  return adaptSupportRequest(updated);
}
