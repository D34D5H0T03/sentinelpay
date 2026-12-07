/**
 * Mask a person's full name for recipient lookup previews so callers can
 * confirm they typed the right wallet number without exposing full PII.
 *
 * Example: "Kabir Ahmed" -> "Ka*** Ah***"
 */
export function maskName(fullName) {
  if (typeof fullName !== "string" || fullName.trim() === "") {
    return "";
  }

  return fullName
    .trim()
    .split(/\s+/)
    .map((word) => `${word.slice(0, 2)}***`)
    .join(" ");
}

export const PUBLIC_REVERSAL_REASON = "Reversed by SentinelPay";

/**
 * Mask internal admin/fraud reversal descriptions and notes when the caller is
 * not an admin or auditor so customers and agents see generic copy instead.
 */
export function maskReversalReason(value, isReversal, canViewInternal = false) {
  if (!isReversal || canViewInternal) {
    return value;
  }

  return PUBLIC_REVERSAL_REASON;
}
