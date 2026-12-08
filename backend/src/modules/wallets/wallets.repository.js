import { mapRow, mapRows } from "../../lib/case.js";

// List every wallet belonging to one account holder with derived balances.
export async function findWalletsByHolderId(executor, holderId) {
  const [rows] = await executor.execute(
    `SELECT
       w.wallet_id,
       w.holder_id,
       w.wallet_no,
       w.label,
       w.status,
       wt.code AS wallet_type,
       w.opened_at,
       vb.balance
     FROM wallets w
     JOIN wallet_types wt
       ON wt.wallet_type_id = w.wallet_type_id
     JOIN v_wallet_balances vb
       ON vb.wallet_id = w.wallet_id
     WHERE w.holder_id = ?
     ORDER BY w.wallet_id ASC`,
    [holderId],
  );

  return mapRows(rows).map((row) => ({
    walletId: Number(row.walletId),
    holderId: Number(row.holderId),
    walletNo: row.walletNo,
    label: row.label,
    status: row.status,
    walletType: row.walletType,
    openedAt: row.openedAt,
    balance: row.balance,
  }));
}

const WALLET_DETAIL_QUERY = `
  SELECT
    w.wallet_id,
    w.holder_id,
    w.wallet_no,
    w.label,
    w.status,
    wt.code AS wallet_type,
    w.opened_at,
    w.closed_at,
    vb.balance,
    h.holder_type,
    h.full_name,
    h.kyc_status,
    u.user_id,
    u.phone
  FROM wallets w
  JOIN wallet_types wt
    ON wt.wallet_type_id = w.wallet_type_id
  JOIN v_wallet_balances vb
    ON vb.wallet_id = w.wallet_id
  JOIN account_holders h
    ON h.holder_id = w.holder_id
  JOIN app_users u
    ON u.user_id = h.user_id
`;

function mapWalletDetailRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    walletId: Number(row.walletId),
    holderId: Number(row.holderId),
    userId: Number(row.userId),
    walletNo: row.walletNo,
    label: row.label,
    status: row.status,
    walletType: row.walletType,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    balance: row.balance,
    holder: {
      id: Number(row.holderId),
      type: row.holderType,
      fullName: row.fullName,
      phone: row.phone,
      kycStatus: row.kycStatus,
    },
  };
}

// Fetch full detail for one wallet by ID, including derived balance and holder summary.
export async function findWalletById(executor, walletId) {
  const [rows] = await executor.execute(
    `${WALLET_DETAIL_QUERY}
     WHERE w.wallet_id = ?
     LIMIT 1`,
    [walletId],
  );

  return rows.length === 0 ? null : mapWalletDetailRow(rows[0]);
}

// Fetch full detail for one wallet by wallet number (used by admin float-load).
export async function findWalletByNo(executor, walletNo) {
  const [rows] = await executor.execute(
    `${WALLET_DETAIL_QUERY}
     WHERE w.wallet_no = ?
     LIMIT 1`,
    [walletNo],
  );

  return rows.length === 0 ? null : mapWalletDetailRow(rows[0]);
}

// Resolve a CUSTOMER holder by phone and pick their first ACTIVE PERSONAL wallet
// (falling back to their first PERSONAL wallet if none are ACTIVE so sp_post_transfer
// records the business failure cleanly).
export async function findPrimaryCustomerWalletByPhone(executor, phone) {
  const [rows] = await executor.execute(
    `SELECT
       u.user_id,
       u.phone,
       h.holder_id,
       h.full_name,
       h.kyc_status,
       w.wallet_id,
       w.wallet_no,
       w.status AS wallet_status
     FROM app_users u
     JOIN account_holders h
       ON h.user_id = u.user_id
      AND h.holder_type = 'CUSTOMER'
     JOIN wallets w
       ON w.holder_id = h.holder_id
     JOIN wallet_types wt
       ON wt.wallet_type_id = w.wallet_type_id
      AND wt.code = 'PERSONAL'
     WHERE u.phone = ?
     ORDER BY (w.status = 'ACTIVE') DESC, w.wallet_id ASC
     LIMIT 1`,
    [phone],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    userId: Number(row.userId),
    phone: row.phone,
    holderId: Number(row.holderId),
    fullName: row.fullName,
    kycStatus: row.kycStatus,
    walletId: Number(row.walletId),
    walletNo: row.walletNo,
    walletStatus: row.walletStatus,
  };
}

// Resolve an agent holder's AGENT_FLOAT wallet with its derived balance.
export async function findAgentFloatWalletByHolderId(executor, holderId) {
  const [rows] = await executor.execute(
    `SELECT
       w.wallet_id,
       w.holder_id,
       w.wallet_no,
       w.label,
       w.status,
       wt.code AS wallet_type,
       w.opened_at,
       vb.balance
     FROM wallets w
     JOIN wallet_types wt
       ON wt.wallet_type_id = w.wallet_type_id
      AND wt.code = 'AGENT_FLOAT'
     JOIN v_wallet_balances vb
       ON vb.wallet_id = w.wallet_id
     WHERE w.holder_id = ?
     ORDER BY (w.status = 'ACTIVE') DESC, w.wallet_id ASC
     LIMIT 1`,
    [holderId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    walletId: Number(row.walletId),
    holderId: Number(row.holderId),
    walletNo: row.walletNo,
    label: row.label,
    status: row.status,
    walletType: row.walletType,
    openedAt: row.openedAt,
    balance: row.balance,
  };
}

// Load active limit rules for a wallet using the same effective-date ordering as sp_post_transfer.
export async function findActiveWalletLimits(executor, walletId) {
  const [rows] = await executor.execute(
    `SELECT
       limit_type,
       max_amount,
       DATE_FORMAT(effective_from, '%Y-%m-%d') AS effective_from,
       DATE_FORMAT(effective_to, '%Y-%m-%d') AS effective_to
     FROM wallet_limits
     WHERE wallet_id = ?
       AND effective_from <= CURDATE()
       AND (effective_to IS NULL OR effective_to >= CURDATE())
     ORDER BY effective_from DESC`,
    [walletId],
  );

  return mapRows(rows);
}

// Compute completed outgoing transfer totals for today and the current month (Dhaka timezone).
export async function findOutgoingLimitUsage(executor, walletId) {
  const [rows] = await executor.execute(
    `SELECT
       COALESCE(SUM(CASE WHEN t.completed_at >= CURDATE() THEN t.amount ELSE 0.00 END), 0.00) AS daily_used,
       COALESCE(SUM(t.amount), 0.00) AS monthly_used
     FROM ledger_accounts la
     JOIN transfer_details td
       ON td.source_account_id = la.ledger_account_id
     JOIN transactions t
       ON t.transaction_id = td.transaction_id
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE la.wallet_id = ?
       AND t.status = 'COMPLETED'
       AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
       AND t.completed_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
    [walletId],
  );

  const row = mapRow(rows[0]);

  return {
    dailyUsed: row.dailyUsed ?? "0.00",
    monthlyUsed: row.monthlyUsed ?? "0.00",
  };
}

// Minimal recipient lookup row before name masking in the service layer.
export async function findWalletLookupByNo(executor, walletNo) {
  const [rows] = await executor.execute(
    `SELECT
       w.wallet_id,
       w.wallet_no,
       w.status,
       wt.code AS wallet_type,
       h.full_name
     FROM wallets w
     JOIN wallet_types wt
       ON wt.wallet_type_id = w.wallet_type_id
     JOIN account_holders h
       ON h.holder_id = w.holder_id
     WHERE w.wallet_no = ?
     LIMIT 1`,
    [walletNo],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    walletId: Number(row.walletId),
    walletNo: row.walletNo,
    status: row.status,
    walletType: row.walletType,
    fullName: row.fullName,
  };
}

// Paginated statement from v_wallet_statement enriched with journal description and counterparty.
export async function listWalletStatement(
  executor,
  walletNo,
  { from, to, pageSize, offset },
) {
  const conditions = ["vs.wallet_no = ?"];
  const params = [walletNo];

  if (from) {
    conditions.push("vs.posted_at >= CONCAT(?, ' 00:00:00')");
    params.push(from);
  }

  if (to) {
    conditions.push("vs.posted_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(to);
  }

  // where clause is not an sqli vuln, because no user input is accepted here for queries
  const whereClause = conditions.join(" AND ");

  const [countRows] = await executor.execute(
    `SELECT COUNT(*) AS total
     FROM v_wallet_statement vs
     WHERE ${whereClause}`,
    params,
  );

  const total = Number(countRows[0].total);

  if (total === 0) {
    return { items: [], total: 0 };
  }

  const [rows] = await executor.execute(
    `SELECT
       vs.entry_id,
       vs.posted_at,
       vs.reference_no,
       vs.txn_type,
       vs.side,
       vs.amount,
       vs.running_balance,
       j.transaction_id,
       j.description,
       CASE
         WHEN e.ledger_account_id = td.source_account_id
           THEN COALESCE(dst_w.wallet_no, dst_la.system_code)
         ELSE COALESCE(src_w.wallet_no, src_la.system_code)
       END AS counterparty
     FROM v_wallet_statement vs
     JOIN ledger_entries e
       ON e.entry_id = vs.entry_id
     JOIN ledger_journals j
       ON j.journal_id = e.journal_id
     LEFT JOIN transfer_details td
       ON td.transaction_id = j.transaction_id
     LEFT JOIN ledger_accounts src_la
       ON src_la.ledger_account_id = td.source_account_id
     LEFT JOIN wallets src_w
       ON src_w.wallet_id = src_la.wallet_id
     LEFT JOIN ledger_accounts dst_la
       ON dst_la.ledger_account_id = td.destination_account_id
     LEFT JOIN wallets dst_w
       ON dst_w.wallet_id = dst_la.wallet_id
     WHERE ${whereClause}
     ORDER BY vs.entry_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items = mapRows(rows).map((row) => ({
    entryId: Number(row.entryId),
    transactionId: Number(row.transactionId),
    postedAt: row.postedAt,
    referenceNo: row.referenceNo,
    txnType: row.txnType,
    description: row.description ? row.description.trim() : "",
    side: row.side,
    amount: row.amount,
    debit: row.side === "DEBIT" ? row.amount : null,
    credit: row.side === "CREDIT" ? row.amount : null,
    counterparty: row.counterparty ?? null,
    runningBalance: row.runningBalance,
  }));

  return { items, total };
}

// Look up wallet type ID by unique code (e.g., PERSONAL).
export async function findWalletTypeIdByCode(executor, code) {
  const [rows] = await executor.execute(
    `SELECT wallet_type_id
     FROM wallet_types
     WHERE code = ?
     LIMIT 1`,
    [code],
  );

  return rows.length > 0 ? Number(rows[0].wallet_type_id) : null;
}

// Create a wallet row (trg_wallets_ai automatically creates its ledger account).
export async function insertWallet(
  executor,
  { holderId, walletTypeId, walletNo, label },
) {
  const [result] = await executor.execute(
    `INSERT INTO wallets (holder_id, wallet_type_id, wallet_no, label)
     VALUES (?, ?, ?, ?)`,
    [holderId, walletTypeId, walletNo, label],
  );

  return Number(result.insertId);
}

// Load all global KYC-tier default wallet limits.
export async function listGlobalWalletLimits(executor) {
  const [rows] = await executor.execute(
    `SELECT
       kyc_status,
       limit_type,
       max_amount,
       updated_at
     FROM global_wallet_limits
     ORDER BY kyc_status ASC, limit_type ASC`,
  );

  return mapRows(rows);
}

// Load global tier limits for a single KYC tier.
export async function findGlobalWalletLimitsForTier(executor, kycStatus) {
  const [rows] = await executor.execute(
    `SELECT
       limit_type,
       max_amount,
       updated_at
     FROM global_wallet_limits
     WHERE kyc_status = ?`,
    [kycStatus],
  );

  return mapRows(rows);
}

// Upsert PER_TXN, DAILY, and MONTHLY global limits for a KYC tier.
export async function upsertGlobalWalletLimits(
  executor,
  kycStatus,
  { perTxn, daily, monthly },
  actorUserId,
) {
  const entries = [
    ["PER_TXN", perTxn],
    ["DAILY", daily],
    ["MONTHLY", monthly],
  ];

  for (const [limitType, maxAmount] of entries) {
    await executor.execute(
      `INSERT INTO global_wallet_limits (kyc_status, limit_type, max_amount, updated_by_user_id)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         max_amount = VALUES(max_amount),
         updated_by_user_id = VALUES(updated_by_user_id)`,
      [kycStatus, limitType, maxAmount, actorUserId],
    );
  }
}

// Load customer-configured self-limits for one wallet.
export async function findWalletSelfLimits(executor, walletId) {
  const [rows] = await executor.execute(
    `SELECT
       limit_type,
       max_amount,
       updated_at
     FROM wallet_self_limits
     WHERE wallet_id = ?`,
    [walletId],
  );

  return mapRows(rows);
}

// Upsert a single customer self-limit row.
export async function upsertWalletSelfLimit(
  executor,
  { walletId, limitType, maxAmount },
) {
  await executor.execute(
    `INSERT INTO wallet_self_limits (wallet_id, limit_type, max_amount)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE
       max_amount = VALUES(max_amount)`,
    [walletId, limitType, maxAmount],
  );
}

// Delete a single customer self-limit row so the wallet reverts to its global/admin ceiling.
export async function deleteWalletSelfLimit(executor, walletId, limitType) {
  const [result] = await executor.execute(
    `DELETE FROM wallet_self_limits
     WHERE wallet_id = ?
       AND limit_type = ?`,
    [walletId, limitType],
  );

  return result.affectedRows;
}

// Rename a wallet's display label.
export async function updateWalletLabel(executor, { walletId, label }) {
  const [result] = await executor.execute(
    `UPDATE wallets
     SET label = ?
     WHERE wallet_id = ?`,
    [label, walletId],
  );

  return result.affectedRows;
}

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Paginated admin wallet search across all holders.
export async function listWalletsForAdmin(
  executor,
  { status, walletType, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (status) {
    conditions.push("w.status = ?");
    params.push(status);
  }

  if (walletType) {
    conditions.push("wt.code = ?");
    params.push(walletType);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      `(w.wallet_no LIKE ? ESCAPE '\\\\'
        OR w.label LIKE ? ESCAPE '\\\\'
        OR h.full_name LIKE ? ESCAPE '\\\\'
        OR u.phone LIKE ? ESCAPE '\\\\')`,
    );
    params.push(likePattern, likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM wallets w
    JOIN wallet_types wt
      ON wt.wallet_type_id = w.wallet_type_id
    JOIN v_wallet_balances vb
      ON vb.wallet_id = w.wallet_id
    JOIN account_holders h
      ON h.holder_id = w.holder_id
    JOIN app_users u
      ON u.user_id = h.user_id
  `;

  const [countRows] = await executor.execute(
    `SELECT COUNT(*) AS total
     ${fromAndJoins}
     WHERE ${whereClause}`,
    params,
  );

  const total = Number(countRows[0].total);

  if (total === 0) {
    return { items: [], total: 0 };
  }

  const [rows] = await executor.execute(
    `SELECT
       w.wallet_id,
       w.holder_id,
       w.wallet_no,
       w.label,
       wt.code AS wallet_type,
       w.status,
       w.opened_at,
       w.closed_at,
       h.full_name AS holder_name,
       u.phone AS holder_phone,
       vb.balance
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY w.wallet_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items = mapRows(rows).map((row) => ({
    walletId: Number(row.walletId),
    holderId: Number(row.holderId),
    walletNo: row.walletNo,
    label: row.label,
    walletType: row.walletType,
    status: row.status,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    holderName: row.holderName,
    holderPhone: row.holderPhone,
    balance: row.balance,
  }));

  return { items, total };
}

// Update wallet status (sets closed_at when closing).
export async function updateWalletStatusRow(executor, { walletId, status }) {
  if (status === "CLOSED") {
    await executor.execute(
      `UPDATE wallets
       SET status = 'CLOSED',
           closed_at = COALESCE(closed_at, NOW())
       WHERE wallet_id = ?`,
      [walletId],
    );
    return;
  }

  await executor.execute(
    `UPDATE wallets
     SET status = ?
     WHERE wallet_id = ?`,
    [status, walletId],
  );
}

function mapWalletLimitRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    walletId: Number(row.walletId),
    limitType: row.limitType,
    maxAmount: row.maxAmount,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
  };
}

// List all limit rows (past, active, future) for one wallet.
export async function listAllWalletLimits(executor, walletId) {
  const [rows] = await executor.execute(
    `SELECT
       wallet_id,
       limit_type,
       max_amount,
       DATE_FORMAT(effective_from, '%Y-%m-%d') AS effective_from,
       DATE_FORMAT(effective_to, '%Y-%m-%d') AS effective_to
     FROM wallet_limits
     WHERE wallet_id = ?
     ORDER BY limit_type ASC, effective_from DESC`,
    [walletId],
  );

  return rows.map(mapWalletLimitRow);
}

export async function findWalletLimitByKey(
  executor,
  { walletId, limitType, effectiveFrom },
) {
  const [rows] = await executor.execute(
    `SELECT
       wallet_id,
       limit_type,
       max_amount,
       DATE_FORMAT(effective_from, '%Y-%m-%d') AS effective_from,
       DATE_FORMAT(effective_to, '%Y-%m-%d') AS effective_to
     FROM wallet_limits
     WHERE wallet_id = ?
       AND limit_type = ?
       AND effective_from = ?
     LIMIT 1`,
    [walletId, limitType, effectiveFrom],
  );

  return rows.length === 0 ? null : mapWalletLimitRow(rows[0]);
}

// Lock limits for (wallet_id, limit_type) and detect overlapping date ranges.
export async function findOverlappingWalletLimit(
  executor,
  { walletId, limitType, effectiveFrom, effectiveTo, excludeFrom = null },
) {
  const [rows] = await executor.execute(
    `SELECT DATE_FORMAT(effective_from, '%Y-%m-%d') AS effective_from
     FROM wallet_limits
     WHERE wallet_id = ?
       AND limit_type = ?
       AND (? IS NULL OR effective_from <> ?)
       AND (effective_to IS NULL OR effective_to >= ?)
       AND (? IS NULL OR effective_from <= ?)
     LIMIT 1
     FOR UPDATE`,
    [
      walletId,
      limitType,
      excludeFrom,
      excludeFrom,
      effectiveFrom,
      effectiveTo,
      effectiveTo,
    ],
  );

  return rows.length > 0 ? rows[0].effective_from : null;
}

export async function insertWalletLimit(
  executor,
  { walletId, limitType, maxAmount, effectiveFrom, effectiveTo },
) {
  await executor.execute(
    `INSERT INTO wallet_limits
       (wallet_id, limit_type, effective_from, max_amount, effective_to)
     VALUES (?, ?, ?, ?, ?)`,
    [walletId, limitType, effectiveFrom, maxAmount, effectiveTo],
  );
}

export async function updateWalletLimitEnd(
  executor,
  { walletId, limitType, effectiveFrom, effectiveTo },
) {
  await executor.execute(
    `UPDATE wallet_limits
     SET effective_to = ?
     WHERE wallet_id = ?
       AND limit_type = ?
       AND effective_from = ?`,
    [effectiveTo, walletId, limitType, effectiveFrom],
  );
}

export async function deleteWalletLimitByKey(
  executor,
  { walletId, limitType, effectiveFrom },
) {
  const [result] = await executor.execute(
    `DELETE FROM wallet_limits
     WHERE wallet_id = ?
       AND limit_type = ?
       AND effective_from = ?`,
    [walletId, limitType, effectiveFrom],
  );

  return result.affectedRows;
}

export async function getMySqlToday(executor) {
  const [rows] = await executor.execute(
    "SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today",
  );
  return rows[0].today;
}
