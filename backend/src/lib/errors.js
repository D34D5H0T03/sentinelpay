const CATALOG = Object.freeze({
  VALIDATION_ERROR: [400, "Some fields are invalid."],
  INVALID_AMOUNT: [400, "Enter an amount greater than zero."],
  UNKNOWN_TRANSACTION_TYPE: [400, "Unsupported transaction type."],

  UNAUTHENTICATED: [401, "Please sign in to continue."],
  FORBIDDEN: [403, "You do not have access to this."],

  NOT_FOUND: [404, "We could not find what you asked for."],

  PHONE_ALREADY_REGISTERED: [409, "This phone number is already registered."],

  CONFLICT: [409, "This conflicts with existing data."],

  CASE_ALREADY_CLOSED: [409, "This case has already been closed."],

  ALREADY_REVERSED: [409, "This transaction has already been reversed."],

  INSUFFICIENT_FUNDS: [422, "Not enough balance in this wallet."],

  PER_TRANSACTION_LIMIT_EXCEEDED: [
    422,
    "This is above the per-transaction limit for this wallet.",
  ],

  DAILY_LIMIT_EXCEEDED: [
    422,
    "This would go over the daily limit for this wallet.",
  ],

  MONTHLY_LIMIT_EXCEEDED: [
    422,
    "This would go over the monthly limit for this wallet.",
  ],

  SOURCE_WALLET_NOT_ACTIVE: [
    422,
    "The wallet you are sending from is not active.",
  ],

  DESTINATION_WALLET_NOT_ACTIVE: [422, "The recipient wallet is not active."],

  SOURCE_NOT_FOUND: [422, "The sending wallet was not found."],

  DESTINATION_NOT_FOUND: [422, "The recipient wallet was not found."],

  SOURCE_AND_DESTINATION_ARE_THE_SAME: [
    422,
    "You cannot send money to the same wallet.",
  ],

  SELF_TRANSFER_REQUIRES_SAME_HOLDER: [
    422,
    "Self transfers must be between wallets owned by the same customer.",
  ],

  NOT_REVERSIBLE: [422, "Only completed transactions can be reversed."],

  REVERSAL_INSUFFICIENT_FUNDS: [
    422,
    "The recipient no longer has enough balance to return this money.",
  ],

  INTERNAL: [500, "Something went wrong on our side."],

  DB_UNAVAILABLE: [
    503,
    "The service is temporarily unavailable. Try again shortly.",
  ],
  
  RATE_LIMITED: [
  429,
  'Too many login attempts. Please try again later.'
],
});

export const POST_TRANSFER_ERROR_CODES = Object.freeze(
  new Set([
    "INVALID_AMOUNT",
    "UNKNOWN_TRANSACTION_TYPE",
    "SOURCE_NOT_FOUND",
    "DESTINATION_NOT_FOUND",
    "SOURCE_AND_DESTINATION_ARE_THE_SAME",
    "SELF_TRANSFER_REQUIRES_SAME_HOLDER",
    "INSUFFICIENT_FUNDS",
    "PER_TRANSACTION_LIMIT_EXCEEDED",
    "DAILY_LIMIT_EXCEEDED",
    "MONTHLY_LIMIT_EXCEEDED",
    "SOURCE_WALLET_NOT_ACTIVE",
    "DESTINATION_WALLET_NOT_ACTIVE",
  ]),
);

export const REVERSE_TRANSACTION_ERROR_MAP = Object.freeze({
  REASON_REQUIRED: "VALIDATION_ERROR",
  ORIGINAL_NOT_FOUND: "NOT_FOUND",
  ALREADY_REVERSED: "ALREADY_REVERSED",
  NOT_REVERSIBLE: "NOT_REVERSIBLE",
  REVERSAL_INSUFFICIENT_FUNDS: "REVERSAL_INSUFFICIENT_FUNDS",
});

export class AppError extends Error {
  constructor(code, options = {}) {
    // Find the corresponding status and default message.
    const entry = Object.hasOwn(CATALOG, code) ? CATALOG[code] : undefined;

    if (!entry) {
      throw new TypeError(`Unknown error code: ${code}`);
    }

    const { message, details, cause } = options;

    super(message ?? entry[1], cause === undefined ? undefined : { cause });

    this.name = "AppError";
    this.code = code;
    this.status = entry[0];

    if (details !== undefined) {
      this.details = details;
    }
  }
}
