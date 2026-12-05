import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";

import { AppError } from "../../lib/errors.js";
import { ROLES } from "../../lib/constants.js";

import { hashPassword, verifyPassword } from "../../lib/password.js";
import { signAuthToken } from "../../lib/jwt.js";

import {
  findLoginRecordByPhone,
  findAuthUserById,
  findRoleId,
  findWalletTypeId,
  insertUser,
  assignRole,
  insertAccountHolder,
  insertWallet,
  insertDefaultWalletLimits,
  updateLastLoginAt,
} from "./auth.repository.js";

// Register a new customer.
export async function registerCustomer(payload) {
  const { fullName, phone, dateOfBirth, address, password } = payload;

  // Hash outside the transaction to avoid holding a database
  // connection while bcrypt performs its CPU-intensive work.
  const passwordHash = await hashPassword(password);

  try {
    return await withTransaction(async (conn) => {
      // Check whether this phone number is already registered.
      const existingUser = await findLoginRecordByPhone(conn, phone);

      if (existingUser) {
        throw new AppError("PHONE_ALREADY_REGISTERED");
      }

      // Retrieve the predefined CUSTOMER role.
      const customerRoleId = await findRoleId(conn, ROLES.CUSTOMER);

      // Retrieve the PERSONAL wallet type.
      const walletTypeId = await findWalletTypeId(conn, "PERSONAL");

      // Missing reference data indicates a server/database setup problem.
      if (!customerRoleId || !walletTypeId) {
        throw new Error(
          "Required customer role or personal wallet type is missing.",
        );
      }

      // 1. Create the login account.
      const userId = await insertUser(conn, phone, passwordHash);

      // 2. Assign the CUSTOMER role.
      await assignRole(conn, userId, customerRoleId);

      // 3. Create the account-holder record.
      const holderId = await insertAccountHolder(conn, userId, {
        fullName,
        dateOfBirth,
        address,
      });

      // 4. Create the first personal wallet.
      // The wallet number is the customer's phone number.
      const walletId = await insertWallet(conn, holderId, walletTypeId, phone);

      // 5. Create default transaction limits.
      await insertDefaultWalletLimits(conn, walletId);

      // All five operations succeed together.
      return {
        id: userId,
        phone,
      };
    });
  } catch (error) {
    // The UNIQUE constraint remains the final protection
    // against two simultaneous registrations using one phone.
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("PHONE_ALREADY_REGISTERED", {
        cause: error,
      });
    }

    throw error;
  }
}

// Authenticate a user using their phone and password.
export async function loginUser(phone, password) {
  const record = await findLoginRecordByPhone(db, phone);

  // verifyPassword also performs a dummy comparison if
  // the phone doesn't exist or the stored hash is invalid.
  const passwordMatches = await verifyPassword(password, record?.passwordHash);

  // Use one generic failure for nonexistent, locked,
  // suspended, and incorrectly authenticated accounts.
  if (!record || !passwordMatches || record.status !== "ACTIVE") {
    throw new AppError("UNAUTHENTICATED", {
      message: "Phone number or password is incorrect.",
    });
  }

  // Record the successful login.
  const updated = await updateLastLoginAt(db, record.id);

  if (!updated) {
    throw new AppError("UNAUTHENTICATED", {
      message: "Phone number or password is incorrect.",
    });
  }

  // Load the user's current profile and roles.
  const user = await findAuthUserById(db, record.id);

  if (!user || user.status !== "ACTIVE") {
    throw new AppError("UNAUTHENTICATED", {
      message: "Phone number or password is incorrect.",
    });
  }

  // Issue the JWT only after successful authentication.
  const token = signAuthToken(user.id);

  return {
    token,
    user,
  };
}
