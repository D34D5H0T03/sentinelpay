import crypto from "node:crypto";

import { SUPPORT_REQUEST_TYPES } from "../../lib/constants.js";
import { mapRow, mapRows } from "../../lib/case.js";

function mapSupportRequestRow(row) {
  return {
    requestId: Number(row.requestId),
    requestNo: row.requestNo,
    requesterUserId: Number(row.requesterUserId),
    requesterName: row.requesterName ?? null,
    requesterPhone: row.requesterPhone ?? null,
    holderId: Number(row.holderId),
    holderKycStatus: row.holderKycStatus ?? null,
    requestType: row.requestType,
    status: row.status,
    walletId: row.walletId !== null ? Number(row.walletId) : null,
    walletNo: row.walletNo ?? null,
    walletLabel: row.walletLabel ?? null,
    walletStatus: row.walletStatus ?? null,
    transactionId:
      row.transactionId !== null ? Number(row.transactionId) : null,
    transactionRef: row.transactionRef ?? null,
    transactionStatus: row.transactionStatus ?? null,
    transactionAmount: row.transactionAmount ?? null,
    limitType: row.limitType ?? null,
    requestedAmount: row.requestedAmount ?? null,
    reason: row.reason,
    reviewedByUserId:
      row.reviewedByUserId !== null ? Number(row.reviewedByUserId) : null,
    reviewerName: row.reviewerName ?? null,
    resolutionNote: row.resolutionNote ?? null,
    linkedCaseId:
      row.linkedCaseId !== null ? Number(row.linkedCaseId) : null,
    linkedCaseNo: row.linkedCaseNo ?? null,
    linkedReversalTxnId:
      row.linkedReversalTxnId !== null
        ? Number(row.linkedReversalTxnId)
        : null,
    linkedReversalRef: row.linkedReversalRef ?? null,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt ?? null,
  };
}

const SUPPORT_BASE_SELECT = `
  SELECT
    sr.request_id,
    sr.request_no,
    sr.requester_user_id,
    h.full_name AS requester_name,
    u.phone AS requester_phone,
    sr.holder_id,
    h.kyc_status AS holder_kyc_status,
    sr.request_type,
    sr.status,
    sr.wallet_id,
    w.wallet_no,
    w.label AS wallet_label,
    w.status AS wallet_status,
    sr.transaction_id,
    t.reference_no AS transaction_ref,
    t.status AS transaction_status,
    t.amount AS transaction_amount,
    sr.limit_type,
    sr.requested_amount,
    sr.reason,
    sr.reviewed_by_user_id,
    COALESCE(rh.full_name, ru.email, ru.phone) AS reviewer_name,
    sr.resolution_note,
    sr.linked_case_id,
    fc.case_no AS linked_case_no,
    sr.linked_reversal_txn_id,
    rev.reference_no AS linked_reversal_ref,
    sr.created_at,
    sr.resolved_at
  FROM support_requests sr
  JOIN app_users u
    ON u.user_id = sr.requester_user_id
  JOIN account_holders h
    ON h.holder_id = sr.holder_id
  LEFT JOIN wallets w
    ON w.wallet_id = sr.wallet_id
  LEFT JOIN transactions t
    ON t.transaction_id = sr.transaction_id
  LEFT JOIN app_users ru
    ON ru.user_id = sr.reviewed_by_user_id
  LEFT JOIN account_holders rh
    ON rh.user_id = ru.user_id
  LEFT JOIN fraud_cases fc
    ON fc.case_id = sr.linked_case_id
  LEFT JOIN transactions rev
    ON rev.transaction_id = sr.linked_reversal_txn_id
`;

export async function findHolderKycForSupport(executor, holderId) {
  const [rows] = await executor.execute(
    `SELECT holder_id, kyc_status
     FROM account_holders
     WHERE holder_id = ?
     LIMIT 1`,
    [holderId],
  );
  if (rows.length === 0) return null;
  const row = mapRow(rows[0]);
  return { holderId: Number(row.holderId), kycStatus: row.kycStatus };
}

export async function findCustomerWalletForSupport(executor, walletId, holderId) {
  const [rows] = await executor.execute(
    `SELECT
       w.wallet_id,
       w.holder_id,
       w.wallet_no,
       w.label,
       w.status,
       wt.code AS wallet_type
     FROM wallets w
     JOIN wallet_types wt
       ON wt.wallet_type_id = w.wallet_type_id
     WHERE w.wallet_id = ?
       AND w.holder_id = ?
     LIMIT 1`,
    [walletId, holderId],
  );
  if (rows.length === 0) return null;
  const row = mapRow(rows[0]);
  return {
    walletId: Number(row.walletId),
    holderId: Number(row.holderId),
    walletNo: row.walletNo,
    label: row.label,
    status: row.status,
    walletType: row.walletType,
  };
}

export async function findCustomerTransactionForSupport(
  executor,
  transactionId,
  holderId,
) {
  const [rows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.status,
       t.amount,
       sw.wallet_id AS source_wallet_id,
       sw.holder_id AS source_holder_id,
       dw.wallet_id AS dest_wallet_id,
       dw.holder_id AS dest_holder_id
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     LEFT JOIN transfer_details td
       ON td.transaction_id = t.transaction_id
     LEFT JOIN ledger_accounts sla
       ON sla.ledger_account_id = td.source_account_id
     LEFT JOIN wallets sw
       ON sw.wallet_id = sla.wallet_id
     LEFT JOIN ledger_accounts dla
       ON dla.ledger_account_id = td.destination_account_id
     LEFT JOIN wallets dw
       ON dw.wallet_id = dla.wallet_id
     WHERE t.transaction_id = ?
       AND (sw.holder_id = ? OR dw.holder_id = ?)
     LIMIT 1`,
    [transactionId, holderId, holderId],
  );
  if (rows.length === 0) return null;
  const row = mapRow(rows[0]);
  return {
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    typeCode: row.typeCode,
    status: row.status,
    amount: row.amount,
    sourceWalletId:
      row.sourceWalletId !== null ? Number(row.sourceWalletId) : null,
    sourceHolderId:
      row.sourceHolderId !== null ? Number(row.sourceHolderId) : null,
    destWalletId: row.destWalletId !== null ? Number(row.destWalletId) : null,
    destHolderId: row.destHolderId !== null ? Number(row.destHolderId) : null,
  };
}

export async function hasOpenDuplicateSupportRequest(
  executor,
  { holderId, requestType, walletId = null, transactionId = null, limitType = null },
) {
  const conditions = [
    "holder_id = ?",
    "request_type = ?",
    "status = 'OPEN'",
  ];
  const params = [holderId, requestType];

  if (transactionId !== null) {
    conditions.push("transaction_id = ?");
    params.push(transactionId);
  }
  if (walletId !== null) {
    conditions.push("wallet_id = ?");
    params.push(walletId);
  }
  if (limitType !== null) {
    conditions.push("limit_type = ?");
    params.push(limitType);
  }

  const [rows] = await executor.execute(
    `SELECT request_id
     FROM support_requests
     WHERE ${conditions.join(" AND ")}
     LIMIT 1`,
    params,
  );
  return rows.length > 0;
}

export async function insertSupportRequest(
  executor,
  {
    dhakaYear,
    requesterUserId,
    holderId,
    requestType,
    walletId = null,
    transactionId = null,
    limitType = null,
    requestedAmount = null,
    reason,
  },
) {
  const tempNo = `TMP-${crypto.randomUUID().slice(0, 12)}`;
  const [res] = await executor.execute(
    `INSERT INTO support_requests
       (request_no, requester_user_id, holder_id, request_type, status,
        wallet_id, transaction_id, limit_type, requested_amount, reason)
     VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?)`,
    [
      tempNo,
      requesterUserId,
      holderId,
      requestType,
      walletId,
      transactionId,
      limitType,
      requestedAmount,
      reason,
    ],
  );

  const requestId = Number(res.insertId);
  const requestNo = `SR-${dhakaYear}-${String(requestId).padStart(4, "0")}`;

  await executor.execute(
    `UPDATE support_requests
     SET request_no = ?
     WHERE request_id = ?`,
    [requestNo, requestId],
  );

  return { requestId, requestNo };
}

export async function findSupportRequestById(
  executor,
  requestId,
  { forUpdate = false } = {},
) {
  const lockClause = forUpdate ? "FOR UPDATE OF sr" : "";
  const [rows] = await executor.execute(
    `${SUPPORT_BASE_SELECT}
     WHERE sr.request_id = ?
     LIMIT 1
     ${lockClause}`,
    [requestId],
  );
  if (rows.length === 0) return null;
  return mapSupportRequestRow(mapRow(rows[0]));
}

export async function listSupportRequestsForCustomer(
  executor,
  requesterUserId,
  { status, requestType, pageSize, offset },
) {
  const conditions = ["sr.requester_user_id = ?"];
  const params = [requesterUserId];

  if (status) {
    conditions.push("sr.status = ?");
    params.push(status);
  }
  if (requestType) {
    conditions.push("sr.request_type = ?");
    params.push(requestType);
  }

  const whereClause = `WHERE ${conditions.join(" AND ")}`;

  const [[countRow]] = await executor.execute(
    `SELECT COUNT(*) AS total
     FROM support_requests sr
     ${whereClause}`,
    params,
  );
  const total = Number(countRow.total);

  const [rows] = await executor.execute(
    `${SUPPORT_BASE_SELECT}
     ${whereClause}
     ORDER BY sr.created_at DESC, sr.request_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  return {
    items: mapRows(rows).map(mapSupportRequestRow),
    total,
  };
}

export async function listSupportRequestsQueue(
  executor,
  { status, requestType, fraudCheckOnly = false, search, pageSize, offset },
) {
  const conditions = [];
  const params = [];

  if (fraudCheckOnly) {
    conditions.push("sr.request_type = ?");
    params.push(SUPPORT_REQUEST_TYPES.FRAUD_CHECK);
  } else if (requestType) {
    conditions.push("sr.request_type = ?");
    params.push(requestType);
  }

  if (status) {
    conditions.push("sr.status = ?");
    params.push(status);
  }

  if (search) {
    const pattern = `%${search}%`;
    conditions.push(
      `(sr.request_no LIKE ? OR u.phone LIKE ? OR h.full_name LIKE ? OR w.wallet_no LIKE ? OR t.reference_no LIKE ?)`,
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const [[countRow]] = await executor.execute(
    `SELECT COUNT(*) AS total
     FROM support_requests sr
     JOIN app_users u
       ON u.user_id = sr.requester_user_id
     JOIN account_holders h
       ON h.holder_id = sr.holder_id
     LEFT JOIN wallets w
       ON w.wallet_id = sr.wallet_id
     LEFT JOIN transactions t
       ON t.transaction_id = sr.transaction_id
     ${whereClause}`,
    params,
  );
  const total = Number(countRow.total);

  const [rows] = await executor.execute(
    `${SUPPORT_BASE_SELECT}
     ${whereClause}
     ORDER BY FIELD(sr.status, 'OPEN', 'APPROVED', 'REJECTED', 'CANCELLED'),
              sr.created_at DESC,
              sr.request_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  return {
    items: mapRows(rows).map(mapSupportRequestRow),
    total,
  };
}

export async function cancelSupportRequestRow(executor, requestId) {
  await executor.execute(
    `UPDATE support_requests
     SET status = 'CANCELLED',
         resolved_at = NOW()
     WHERE request_id = ?
       AND status = 'OPEN'`,
    [requestId],
  );
}

export async function resolveSupportRequestRow(
  executor,
  {
    requestId,
    status,
    reviewedByUserId,
    resolutionNote,
    linkedCaseId = null,
    linkedReversalTxnId = null,
  },
) {
  await executor.execute(
    `UPDATE support_requests
     SET status = ?,
         reviewed_by_user_id = ?,
         resolution_note = ?,
         linked_case_id = COALESCE(?, linked_case_id),
         linked_reversal_txn_id = COALESCE(?, linked_reversal_txn_id),
         resolved_at = NOW()
     WHERE request_id = ?
       AND status = 'OPEN'`,
    [
      status,
      reviewedByUserId,
      resolutionNote,
      linkedCaseId,
      linkedReversalTxnId,
      requestId,
    ],
  );
}
