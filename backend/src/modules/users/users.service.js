import { db } from "../../config/db.js";
import { withTransaction } from "../../db/withTransaction.js";
import { USER_STATUSES } from "../../lib/constants.js";
import { AppError } from "../../lib/errors.js";
import { hashPassword, verifyPassword } from "../../lib/password.js";

import {
  findCurrentUserProfile,
  findPasswordRecordByUserId,
  updateHolderAddress,
  updatePasswordHash,
  updateUserEmail,
} from "./users.repository.js";

// Update email (any user) and/or residential address (customer/agent holders).
export async function updateMyProfile(user, payload) {
  if (payload.address !== undefined && !user?.holder?.id) {
    throw new AppError("VALIDATION_ERROR", {
      message: "Address updates apply only to customer or agent accounts.",
      details: [
        {
          field: "address",
          message: "Staff accounts do not have a holder address.",
        },
      ],
    });
  }

  try {
    await withTransaction(async (conn) => {
      if (payload.email !== undefined) {
        await updateUserEmail(conn, user.id, payload.email);
      }

      if (payload.address !== undefined) {
        await updateHolderAddress(conn, user.holder.id, payload.address);
      }
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      throw new AppError("CONFLICT", {
        message: "This email address is already in use.",
        cause: error,
      });
    }

    throw error;
  }

  const profile = await findCurrentUserProfile(db, user.id);

  if (!profile) {
    throw new AppError("NOT_FOUND");
  }

  return profile;
}

// Verify current password and replace it with a new bcrypt hash.
export async function changeMyPassword(user, { currentPassword, newPassword }) {
  const record = await findPasswordRecordByUserId(db, user.id);
  const matches = await verifyPassword(currentPassword, record?.passwordHash);

  // Return 400 (not 401) on wrong current password so UI clients don't treat it as session expiry.
  if (!record || record.status !== USER_STATUSES.ACTIVE || !matches) {
    throw new AppError("VALIDATION_ERROR", {
      message: "Current password is incorrect.",
      details: [
        {
          field: "currentPassword",
          message: "Current password is incorrect.",
        },
      ],
    });
  }

  // Hash outside any database connection/transaction.
  const passwordHash = await hashPassword(newPassword);
  const updatedRows = await updatePasswordHash(db, user.id, passwordHash);

  if (updatedRows === 0) {
    throw new AppError("UNAUTHENTICATED");
  }

  return {
    message: "Password updated successfully.",
  };
}
