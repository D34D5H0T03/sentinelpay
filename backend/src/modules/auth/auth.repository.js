// Find login credentials using a phone number.
export async function findLoginRecordByPhone(executor, phone) {
  const [rows] = await executor.execute(
    `SELECT user_id, password_hash, status
     FROM app_users
     WHERE phone = ?
     LIMIT 1`,
    [phone],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];

  return {
    id: Number(row.user_id),
    passwordHash: row.password_hash,
    status: row.status,
  };
}

// Find a user's current profile and roles.
export async function findAuthUserById(executor, userId) {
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
       h.kyc_status
     FROM app_users u
     LEFT JOIN account_holders h
       ON h.user_id = u.user_id
     WHERE u.user_id = ?
     LIMIT 1`,
    [userId],
  );

  if (users.length === 0) {
    return null;
  }

  const row = users[0];

  const [roleRows] = await executor.execute(
    `SELECT r.role_name
     FROM user_roles ur
     JOIN roles r ON r.role_id = ur.role_id
     WHERE ur.user_id = ?
     ORDER BY r.role_name`,
    [userId],
  );

  return {
    id: Number(row.user_id),
    phone: row.phone,
    email: row.email ?? null,
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at ?? null,

    roles: roleRows.map((role) => role.role_name),

    holder:
      row.holder_id === null
        ? null
        : {
            id: Number(row.holder_id),
            type: row.holder_type,
            fullName: row.full_name,
            dateOfBirth: row.date_of_birth,
            address: row.address,
            kycStatus: row.kyc_status,
          },
  };
}

// Look up a role ID using its unique name.
export async function findRoleId(executor, roleName) {
  const [rows] = await executor.execute(
    `SELECT role_id
     FROM roles
     WHERE role_name = ?
     LIMIT 1`,
    [roleName],
  );

  return rows.length > 0 ? Number(rows[0].role_id) : null;
}

// Find a wallet type using its unique code.
export async function findWalletTypeId(executor, code) {
  const [rows] = await executor.execute(
    `SELECT wallet_type_id
     FROM wallet_types
     WHERE code = ?
     LIMIT 1`,
    [code],
  );

  return rows.length > 0 ? Number(rows[0].wallet_type_id) : null;
}

// Create a login account.
export async function insertUser(executor, phone, passwordHash) {
  const [result] = await executor.execute(
    `INSERT INTO app_users (phone, password_hash)
     VALUES (?, ?)`,
    [phone, passwordHash],
  );

  return Number(result.insertId);
}

// Assign a role to a user.
export async function assignRole(executor, userId, roleId) {
  await executor.execute(
    `INSERT INTO user_roles (user_id, role_id)
     VALUES (?, ?)`,
    [userId, roleId],
  );
}

// Create the customer's account-holder record.
export async function insertAccountHolder(
  executor,
  userId,
  { fullName, dateOfBirth, address },
) {
  const [result] = await executor.execute(
    `INSERT INTO account_holders
       (user_id, holder_type, full_name, date_of_birth, address)
     VALUES (?, 'CUSTOMER', ?, ?, ?)`,
    [userId, fullName, dateOfBirth, address],
  );

  return Number(result.insertId);
}

// Create the initial personal wallet.
// The database trigger creates its corresponding ledger account.
export async function insertWallet(executor, holderId, walletTypeId, walletNo) {
  const [result] = await executor.execute(
    `INSERT INTO wallets
       (holder_id, wallet_type_id, wallet_no)
     VALUES (?, ?, ?)`,
    [holderId, walletTypeId, walletNo],
  );

  return Number(result.insertId);
}

// Apply the same initial limits used by the demo database.
export async function insertDefaultWalletLimits(executor, walletId) {
  await executor.execute(
    `INSERT INTO wallet_limits
       (wallet_id, limit_type, effective_from, max_amount)
     VALUES
       (?, 'PER_TXN', CURDATE(), 25000.00),
       (?, 'DAILY', CURDATE(), 50000.00),
       (?, 'MONTHLY', CURDATE(), 200000.00)`,
    [walletId, walletId, walletId],
  );
}

// Update the last-login timestamp, but only for active users.
export async function updateLastLoginAt(executor, userId) {
  await executor.execute(
    `UPDATE app_users
     SET last_login_at = NOW()
     WHERE user_id = ?
       AND status = 'ACTIVE'`,
    [userId]
  );

  // Verify the account is still active.
  const [rows] = await executor.execute(
    `SELECT status
     FROM app_users
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  return rows.length === 1 && rows[0].status === 'ACTIVE';
}
