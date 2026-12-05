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
