import { AppError } from "./errors.js";
import { ROLES } from "./constants.js";

/**
 * Check whether an authenticated user holds at least one of the allowed roles.
 */
export function hasAnyRole(user, allowedRoles) {
  if (!user || !Array.isArray(user.roles)) {
    return false;
  }

  return user.roles.some((role) => allowedRoles.includes(role));
}

/**
 * Verify that a wallet exists and belongs to the authenticated holder.
 * Returns 404 (not 403) when owned by someone else so callers cannot probe IDs.
 */
export function assertWalletOwnedBy(wallet, user) {
  const userHolderId = user?.holder?.id;

  if (!wallet || !userHolderId || Number(wallet.holderId) !== Number(userHolderId)) {
    throw new AppError("NOT_FOUND");
  }
}

/**
 * Verify that the caller can read a wallet's details or statement:
 * either the wallet's owner, an ADMIN, or an AUDITOR.
 * Other holders receive 404 so wallet existence is never leaked.
 */
export function assertWalletReadableBy(wallet, user) {
  if (!wallet) {
    throw new AppError("NOT_FOUND");
  }

  if (hasAnyRole(user, [ROLES.ADMIN, ROLES.AUDITOR])) {
    return;
  }

  assertWalletOwnedBy(wallet, user);
}
