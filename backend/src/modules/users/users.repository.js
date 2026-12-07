import { mapRow } from "../../lib/case.js";

// Update the authenticated user's email address (nullable).
export async function updateUserEmail(executor, userId, email) {
  await executor.execute(
    `UPDATE app_users
     SET email = ?
     WHERE user_id = ?`,
    [email, userId],
  );
}

// Update the holder's residential address.
export async function updateHolderAddress(executor, holderId, address) {
  await executor.execute(
    `UPDATE account_holders
     SET address = ?
     WHERE holder_id = ?`,
    [address, holderId],
  );
}

// Fetch the updated profile summary for the authenticated user.
export async function findCurrentUserProfile(executor, userId) {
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

  return {
    id: Number(row.userId),
    phone: row.phone,
    email: row.email,
    status: row.status,
    createdAt: row.createdAt,
    lastLoginAt: row.lastLoginAt,
    roles: roleRows.map((role) => role.role_name),
    holder:
      row.holderId === null
        ? null
        : {
            id: Number(row.holderId),
            type: row.holderType,
            fullName: row.fullName,
            dateOfBirth: row.dateOfBirth,
            address: row.address,
            kycStatus: row.kycStatus,
          },
  };
}

// Read the user's current password hash and status for password verification.
export async function findPasswordRecordByUserId(executor, userId) {
  const [rows] = await executor.execute(
    `SELECT user_id, password_hash, status
     FROM app_users
     WHERE user_id = ?
     LIMIT 1`,
    [userId],
  );

  if (rows.length === 0) {
    return null;
  }

  const row = mapRow(rows[0]);

  return {
    id: Number(row.userId),
    passwordHash: row.passwordHash,
    status: row.status,
  };
}

// Persist a newly hashed password for an active account.
export async function updatePasswordHash(executor, userId, passwordHash) {
  const [result] = await executor.execute(
    `UPDATE app_users
     SET password_hash = ?
     WHERE user_id = ?
       AND status = 'ACTIVE'`,
    [passwordHash, userId],
  );

  return result.affectedRows;
}
