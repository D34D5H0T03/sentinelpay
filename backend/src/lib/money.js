// Money values cross the API and database boundaries as two-decimal strings.
// Converting to integer paisa (1 Taka = 100 Paisa) avoids IEEE-754 rounding drift.
const MONEY_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse a decimal money string (or 0/nullish fallback) into integer paisa.
 */
export function toPaisa(value) {
  if (value === null || value === undefined || value === "") {
    return 0;
  }

  const normalized = String(value).trim();
  const match = MONEY_PATTERN.exec(normalized);

  if (!match) {
    throw new TypeError(`Invalid money string: ${value}`);
  }

  const [, sign, wholePart, fractionPart = ""] = match;
  const whole = Number(wholePart);
  const fraction = Number(fractionPart.padEnd(2, "0"));
  const paisa = whole * 100 + fraction;

  if (!Number.isSafeInteger(paisa)) {
    throw new RangeError(`Money amount exceeds safe integer range: ${value}`);
  }

  return sign && paisa !== 0 ? -paisa : paisa;
}

/**
 * Format an integer paisa amount back into a two-decimal string.
 */
export function fromPaisa(paisa) {
  if (!Number.isSafeInteger(paisa)) {
    throw new TypeError(`Expected safe integer paisa, received: ${paisa}`);
  }

  const isNegative = paisa < 0;
  const absPaisa = Math.abs(paisa);
  const whole = Math.floor(absPaisa / 100);
  const fraction = String(absPaisa % 100).padStart(2, "0");
  const formatted = `${whole}.${fraction}`;

  return isNegative ? `-${formatted}` : formatted;
}

export function addMoney(left, right) {
  return fromPaisa(toPaisa(left) + toPaisa(right));
}

export function subtractMoney(left, right) {
  return fromPaisa(toPaisa(left) - toPaisa(right));
}

export function compareMoney(left, right) {
  return toPaisa(left) - toPaisa(right);
}

/**
 * Clamp negative remaining amounts (for example if a limit was lowered mid-day) to "0.00".
 */
export function clampNonNegativeMoney(value) {
  return toPaisa(value) < 0 ? "0.00" : fromPaisa(toPaisa(value));
}

export function normalizeMoney(value) {
  return fromPaisa(toPaisa(value));
}

export function isPositiveMoney(value) {
  return toPaisa(value) > 0;
}
