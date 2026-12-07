import { mapRow, mapRows } from "../../lib/case.js";

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

// Paginated admin user search with role filter, status filter, and batch role loading.
export async function listUsers(
  executor,
  { role, status, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (status) {
    conditions.push("u.status = ?");
    params.push(status);
  }

  if (role) {
    conditions.push(
      `EXISTS (
         SELECT 1
         FROM user_roles ur_f
         JOIN roles r_f ON r_f.role_id = ur_f.role_id
         WHERE ur_f.user_id = u.user_id
           AND r_f.role_name = ?
       )`,
    );
    params.push(role);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      `(u.phone LIKE ? ESCAPE '\\\\'
        OR COALESCE(u.email, '') LIKE ? ESCAPE '\\\\'
        OR COALESCE(h.full_name, '') LIKE ? ESCAPE '\\\\')`,
    );
    params.push(likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM app_users u
    LEFT JOIN account_holders h
      ON h.user_id = u.user_id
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
       u.user_id,
       u.phone,
       u.email,
       u.status,
       u.created_at,
       u.last_login_at,
       h.holder_id,
       h.holder_type,
       h.full_name,
       h.kyc_status
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY u.user_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const mappedUsers = mapRows(rows);
  const userIds = mappedUsers.map((u) => Number(u.userId));
  const placeholders = userIds.map(() => "?").join(", ");

  const [roleRows] = await executor.execute(
    `SELECT ur.user_id, r.role_name
     FROM user_roles ur
     JOIN roles r
       ON r.role_id = ur.role_id
     WHERE ur.user_id IN (${placeholders})
     ORDER BY r.role_name ASC`,
    userIds,
  );

  const rolesByUser = new Map();
  for (const r of roleRows) {
    const uid = Number(r.user_id);
    if (!rolesByUser.has(uid)) {
      rolesByUser.set(uid, []);
    }
    rolesByUser.get(uid).push(r.role_name);
  }

  const items = mappedUsers.map((row) => {
    const userId = Number(row.userId);

    return {
      userId,
      phone: row.phone,
      email: row.email,
      status: row.status,
      roles: rolesByUser.get(userId) ?? [],
      holderId: row.holderId !== null ? Number(row.holderId) : null,
      holderType: row.holderType ?? null,
      fullName: row.fullName ?? null,
      kycStatus: row.kycStatus ?? null,
      createdAt: row.createdAt,
      lastLoginAt: row.lastLoginAt,
    };
  });

  return { items, total };
}

// Fetch one user with roles, holder, agent profile, wallets, and recent activity.
export async function findUserDetailById(executor, userId) {
  const [users] = await executor.execute(
    `SELECT
       u.user_id,
       u.phone,
       u.email,
       u.status,
       u.created_at,
       u.last_login_at,
       h.holder_id,
       h.holder_type,
       h.full_name,
       DATE_FORMAT(h.date_of_birth, '%Y-%m-%d') AS date_of_birth,
       h.address,
       h.kyc_status,
       ap.agent_code,
       ap.outlet_name,
       ap.district,
       ap.commission_rate
     FROM app_users u
     LEFT JOIN account_holders h
       ON h.user_id = u.user_id
     LEFT JOIN agent_profiles ap
       ON ap.holder_id = h.holder_id
     WHERE u.user_id = ?
     LIMIT 1`,
    [userId],
  );

  if (users.length === 0) {
    return null;
  }

  const row = mapRow(users[0]);

  const [roleRows] = await executor.execute(
    `SELECT r.role_name
     FROM user_roles ur
     JOIN roles r
       ON r.role_id = ur.role_id
     WHERE ur.user_id = ?
     ORDER BY r.role_name ASC`,
    [userId],
  );

  const holderId = row.holderId !== null ? Number(row.holderId) : null;

  let wallets = [];
  if (holderId !== null) {
    const [walletRows] = await executor.execute(
      `SELECT
         w.wallet_id,
         w.wallet_no,
         w.label,
         wt.code AS wallet_type,
         w.status,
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

    wallets = mapRows(walletRows).map((w) => ({
      walletId: Number(w.walletId),
      walletNo: w.walletNo,
      label: w.label,
      walletType: w.walletType,
      status: w.status,
      openedAt: w.openedAt,
      balance: w.balance,
    }));
  }

  const [recentTxnRows] = await executor.execute(
    `SELECT
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.status,
       t.amount,
       t.fee_amount,
       t.created_at,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     LEFT JOIN transfer_details td
       ON td.transaction_id = t.transaction_id
     LEFT JOIN ledger_accounts src_la
       ON src_la.ledger_account_id = td.source_account_id
     LEFT JOIN wallets src_w
       ON src_w.wallet_id = src_la.wallet_id
     LEFT JOIN ledger_accounts dst_la
       ON dst_la.ledger_account_id = td.destination_account_id
     LEFT JOIN wallets dst_w
       ON dst_w.wallet_id = dst_la.wallet_id
     WHERE t.initiated_by_user_id = ?
        OR src_w.holder_id = ?
        OR dst_w.holder_id = ?
     ORDER BY t.created_at DESC, t.transaction_id DESC
     LIMIT 10`,
    [userId, holderId ?? 0, holderId ?? 0],
  );

  return {
    userId: Number(row.userId),
    phone: row.phone,
    email: row.email,
    status: row.status,
    roles: roleRows.map((r) => r.role_name),
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt,
    holder:
      holderId === null
        ? null
        : {
            holderId,
            holderType: row.holderType,
            fullName: row.fullName,
            dateOfBirth: row.dateOfBirth,
            address: row.address,
            kycStatus: row.kycStatus,
          },
    agentProfile:
      row.agentCode === null
        ? null
        : {
            agentCode: row.agentCode,
            outletName: row.outletName,
            district: row.district,
            commissionRate: row.commissionRate,
          },
    wallets,
    recentTransactions: mapRows(recentTxnRows).map((t) => ({
      transactionId: Number(t.transactionId),
      referenceNo: t.referenceNo,
      typeCode: t.typeCode,
      status: t.status,
      amount: t.amount,
      feeAmount: t.feeAmount,
      sourceRef: t.sourceRef ?? null,
      destRef: t.destRef ?? null,
      createdAt: t.createdAt,
    })),
  };
}

export async function findRolesByNames(executor, roleNames) {
  const placeholders = roleNames.map(() => "?").join(", ");
  const [rows] = await executor.execute(
    `SELECT role_id, role_name
     FROM roles
     WHERE role_name IN (${placeholders})`,
    roleNames,
  );

  return mapRows(rows).map((r) => ({
    roleId: Number(r.roleId),
    roleName: r.roleName,
  }));
}

export async function insertUserRecord(
  executor,
  { phone, email = null, passwordHash },
) {
  const [result] = await executor.execute(
    `INSERT INTO app_users (phone, email, password_hash)
     VALUES (?, ?, ?)`,
    [phone, email, passwordHash],
  );

  return Number(result.insertId);
}

export async function replaceUserRoles(executor, userId, roleIds) {
  await executor.execute(
    `DELETE FROM user_roles
     WHERE user_id = ?`,
    [userId],
  );

  if (roleIds.length === 0) {
    return;
  }

  const placeholders = roleIds.map(() => "(?, ?)").join(", ");
  const values = [];
  for (const roleId of roleIds) {
    values.push(userId, roleId);
  }

  await executor.execute(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES ${placeholders}`,
    values,
  );
}

export async function updateUserStatusRow(executor, userId, status) {
  await executor.execute(
    `UPDATE app_users
     SET status = ?
     WHERE user_id = ?`,
    [status, userId],
  );
}

export async function findUserPhoneExists(executor, phone) {
  const [rows] = await executor.execute(
    `SELECT user_id
     FROM app_users
     WHERE phone = ?
     LIMIT 1`,
    [phone],
  );

  return rows.length > 0;
}

// Paginated KYC queue for account holders.
export async function listHolders(
  executor,
  { kycStatus, holderType, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (kycStatus) {
    conditions.push("h.kyc_status = ?");
    params.push(kycStatus);
  }

  if (holderType) {
    conditions.push("h.holder_type = ?");
    params.push(holderType);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      `(h.full_name LIKE ? ESCAPE '\\\\'
        OR u.phone LIKE ? ESCAPE '\\\\'
        OR COALESCE(u.email, '') LIKE ? ESCAPE '\\\\')`,
    );
    params.push(likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM account_holders h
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
       h.holder_id,
       h.user_id,
       h.holder_type,
       h.full_name,
       DATE_FORMAT(h.date_of_birth, '%Y-%m-%d') AS date_of_birth,
       h.address,
       h.kyc_status,
       h.created_at,
       u.phone,
       u.email,
       u.status AS user_status
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY h.holder_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items = mapRows(rows).map((row) => ({
    holderId: Number(row.holderId),
    userId: Number(row.userId),
    holderType: row.holderType,
    fullName: row.fullName,
    dateOfBirth: row.dateOfBirth,
    address: row.address,
    kycStatus: row.kycStatus,
    phone: row.phone,
    email: row.email,
    userStatus: row.userStatus,
    createdAt: row.createdAt,
  }));

  return { items, total };
}

export async function findHolderById(executor, holderId) {
  const [rows] = await executor.execute(
    `SELECT
       h.holder_id,
       h.user_id,
       h.holder_type,
       h.full_name,
       DATE_FORMAT(h.date_of_birth, '%Y-%m-%d') AS date_of_birth,
       h.address,
       h.kyc_status,
       h.created_at
     FROM account_holders h
     WHERE h.holder_id = ?
     LIMIT 1`,
    [holderId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    holderId: Number(row.holderId),
    userId: Number(row.userId),
    holderType: row.holderType,
    fullName: row.fullName,
    dateOfBirth: row.dateOfBirth,
    address: row.address,
    kycStatus: row.kycStatus,
    createdAt: row.createdAt,
  };
}

export async function updateHolderKycRow(executor, holderId, kycStatus) {
  await executor.execute(
    `UPDATE account_holders
     SET kyc_status = ?
     WHERE holder_id = ?`,
    [kycStatus, holderId],
  );
}

export async function insertAccountHolderRecord(
  executor,
  { userId, holderType, fullName, dateOfBirth, address, kycStatus },
) {
  const [result] = await executor.execute(
    `INSERT INTO account_holders
       (user_id, holder_type, full_name, date_of_birth, address, kyc_status)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, holderType, fullName, dateOfBirth, address, kycStatus],
  );

  return Number(result.insertId);
}

export async function insertAgentProfileRecord(
  executor,
  { holderId, agentCode, outletName, district, commissionRate },
) {
  await executor.execute(
    `INSERT INTO agent_profiles
       (holder_id, agent_code, outlet_name, district, commission_rate)
     VALUES (?, ?, ?, ?, ?)`,
    [holderId, agentCode, outletName, district, commissionRate],
  );
}

export async function findAgentByHolderId(executor, holderId) {
  const [rows] = await executor.execute(
    `SELECT
       h.holder_id,
       h.user_id,
       u.phone,
       u.email,
       u.status AS user_status,
       h.full_name,
       h.kyc_status,
       ap.agent_code,
       ap.outlet_name,
       ap.district,
       ap.commission_rate,
       w.wallet_id,
       w.wallet_no,
       w.status AS wallet_status,
       vb.balance
     FROM account_holders h
     JOIN app_users u
       ON u.user_id = h.user_id
     JOIN agent_profiles ap
       ON ap.holder_id = h.holder_id
     LEFT JOIN wallets w
       ON w.holder_id = h.holder_id
     LEFT JOIN v_wallet_balances vb
       ON vb.wallet_id = w.wallet_id
     WHERE h.holder_id = ?
     LIMIT 1`,
    [holderId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    holderId: Number(row.holderId),
    userId: Number(row.userId),
    phone: row.phone,
    email: row.email,
    status: row.userStatus,
    fullName: row.fullName,
    kycStatus: row.kycStatus,
    agentProfile: {
      agentCode: row.agentCode,
      outletName: row.outletName,
      district: row.district,
      commissionRate: row.commissionRate,
    },
    walletId: row.walletId !== null ? Number(row.walletId) : null,
    walletNo: row.walletNo ?? null,
    walletStatus: row.walletStatus ?? null,
    balance: row.balance ?? "0.00",
  };
}

export async function listAgents(executor) {
  const [rows] = await executor.execute(
    `SELECT
       h.holder_id,
       h.user_id,
       u.phone,
       u.email,
       u.status AS user_status,
       h.full_name,
       h.kyc_status,
       ap.agent_code,
       ap.outlet_name,
       ap.district,
       ap.commission_rate,
       w.wallet_id,
       w.wallet_no,
       w.status AS wallet_status,
       vb.balance
     FROM agent_profiles ap
     JOIN account_holders h
       ON h.holder_id = ap.holder_id
     JOIN app_users u
       ON u.user_id = h.user_id
     LEFT JOIN wallets w
       ON w.holder_id = h.holder_id
     LEFT JOIN v_wallet_balances vb
       ON vb.wallet_id = w.wallet_id
     ORDER BY h.holder_id DESC`,
  );

  return mapRows(rows).map((row) => ({
    holderId: Number(row.holderId),
    userId: Number(row.userId),
    phone: row.phone,
    email: row.email,
    status: row.userStatus,
    fullName: row.fullName,
    kycStatus: row.kycStatus,
    agentProfile: {
      agentCode: row.agentCode,
      outletName: row.outletName,
      district: row.district,
      commissionRate: row.commissionRate,
    },
    walletId: row.walletId !== null ? Number(row.walletId) : null,
    walletNo: row.walletNo ?? null,
    walletStatus: row.walletStatus ?? null,
    balance: row.balance ?? "0.00",
  }));
}

export async function updateAgentProfileRow(
  executor,
  holderId,
  { outletName, district, commissionRate },
) {
  await executor.execute(
    `UPDATE agent_profiles
     SET outlet_name = ?,
         district = ?,
         commission_rate = ?
     WHERE holder_id = ?`,
    [outletName, district, commissionRate, holderId],
  );
}

// Platform-wide paginated transactions search for ADMIN and AUDITOR.
export async function listAllTransactions(
  executor,
  { type, status, from, to, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (type) {
    conditions.push("tt.code = ?");
    params.push(type);
  }

  if (status) {
    conditions.push("t.status = ?");
    params.push(status);
  }

  if (from) {
    conditions.push(
      "COALESCE(t.completed_at, t.created_at) >= CONCAT(?, ' 00:00:00')",
    );
    params.push(from);
  }

  if (to) {
    conditions.push(
      "COALESCE(t.completed_at, t.created_at) < DATE_ADD(?, INTERVAL 1 DAY)",
    );
    params.push(to);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      `(t.reference_no LIKE ? ESCAPE '\\\\'
        OR COALESCE(src_w.wallet_no, src_la.system_code) LIKE ? ESCAPE '\\\\'
        OR COALESCE(dst_w.wallet_no, dst_la.system_code) LIKE ? ESCAPE '\\\\')`,
    );
    params.push(likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM transactions t
    JOIN transaction_types tt
      ON tt.type_id = t.type_id
    LEFT JOIN transfer_details td
      ON td.transaction_id = t.transaction_id
    LEFT JOIN ledger_accounts src_la
      ON src_la.ledger_account_id = td.source_account_id
    LEFT JOIN wallets src_w
      ON src_w.wallet_id = src_la.wallet_id
    LEFT JOIN ledger_accounts dst_la
      ON dst_la.ledger_account_id = td.destination_account_id
    LEFT JOIN wallets dst_w
      ON dst_w.wallet_id = dst_la.wallet_id
    LEFT JOIN transactions rev
      ON t.status = 'REVERSED'
     AND rev.reversal_of_transaction_id = t.transaction_id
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
       t.transaction_id,
       t.reference_no,
       tt.code AS type_code,
       t.initiated_by_user_id,
       t.status,
       t.amount,
       t.fee_amount,
       t.failure_reason,
       t.reversal_of_transaction_id,
       rev.transaction_id AS reversed_by_transaction_id,
       t.created_at,
       t.completed_at,
       td.note,
       COALESCE(src_w.wallet_no, src_la.system_code) AS source_ref,
       COALESCE(dst_w.wallet_no, dst_la.system_code) AS dest_ref
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY t.created_at DESC, t.transaction_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  const items = mapRows(rows).map((row) => ({
    transactionId: Number(row.transactionId),
    referenceNo: row.referenceNo,
    typeCode: row.typeCode,
    initiatedByUserId: Number(row.initiatedByUserId),
    status: row.status,
    amount: row.amount,
    feeAmount: row.feeAmount,
    failureReason: row.failureReason,
    reversalOfTransactionId:
      row.reversalOfTransactionId !== null
        ? Number(row.reversalOfTransactionId)
        : null,
    reversedByTransactionId:
      row.reversedByTransactionId !== null
        ? Number(row.reversedByTransactionId)
        : null,
    sourceRef: row.sourceRef ?? null,
    destRef: row.destRef ?? null,
    note: row.note ?? null,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  }));

  return { items, total };
}

// Compute live KPIs for the admin dashboard.
export async function findDashboardStats(executor) {
  const [[userRow]] = await executor.execute(
    `SELECT COUNT(*) AS active_users
     FROM app_users
     WHERE status = 'ACTIVE'`,
  );

  const [[txnRow]] = await executor.execute(
    `SELECT
       COALESCE(SUM(t.amount), 0.00) AS today_volume,
       COALESCE(SUM(t.fee_amount), 0.00) AS today_fees
     FROM transactions t
     JOIN transaction_types tt
       ON tt.type_id = t.type_id
     WHERE t.status = 'COMPLETED'
       AND tt.code <> 'REVERSAL'
       AND t.completed_at >= CURDATE()`,
  );

  const [[alertRow]] = await executor.execute(
    `SELECT COUNT(*) AS open_alerts
     FROM risk_alerts
     WHERE status = 'OPEN'`,
  );

  return {
    activeUsers: Number(userRow.active_users ?? 0),
    todayVolume: txnRow.today_volume ?? "0.00",
    todayFees: txnRow.today_fees ?? "0.00",
    openAlerts: Number(alertRow.open_alerts ?? 0),
  };
}
