export const ROLES = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  AGENT: 'AGENT',
  FRAUD_ANALYST: 'FRAUD_ANALYST',
  ADMIN: 'ADMIN',
  AUDITOR: 'AUDITOR'
});

export const USER_STATUSES = Object.freeze({
  ACTIVE: 'ACTIVE',
  LOCKED: 'LOCKED',
  SUSPENDED: 'SUSPENDED'
});

export const HOLDER_TYPES = Object.freeze({
  CUSTOMER: 'CUSTOMER',
  AGENT: 'AGENT'
});

export const KYC_STATUSES = Object.freeze({
  UNVERIFIED: 'UNVERIFIED',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED'
});

export const WALLET_TYPES = Object.freeze({
  PERSONAL: 'PERSONAL',
  AGENT_FLOAT: 'AGENT_FLOAT'
});

export const WALLET_STATUSES = Object.freeze({
  ACTIVE: 'ACTIVE',
  FROZEN: 'FROZEN',
  CLOSED: 'CLOSED'
});

export const LIMIT_TYPES = Object.freeze({
  PER_TXN: 'PER_TXN',
  DAILY: 'DAILY',
  MONTHLY: 'MONTHLY'
});

export const TXN_TYPES = Object.freeze({
  SEND_MONEY: 'SEND_MONEY',
  SELF_TRANSFER: 'SELF_TRANSFER',
  CASH_IN: 'CASH_IN',
  CASH_OUT: 'CASH_OUT',
  FLOAT_LOAD: 'FLOAT_LOAD',
  REVERSAL: 'REVERSAL'
});

export const TXN_STATUSES = Object.freeze({
  INITIATED: 'INITIATED',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  REVERSED: 'REVERSSED'
});

export const LEDGER_ACCOUNT_KINDS = Object.freeze({
  WALLET: 'WALLET',
  SYSTEM: 'SYSTEM'
});

export const JOURNAL_STATUSES = Object.freeze({
  PENDING: 'PENDING',
  POSTED: 'POSTED'
});

export const LEDGER_SIDES = Object.freeze({
  DEBIT: 'DEBIT',
  CREDIT: 'CREDIT'
});

export const RISK_RULES = Object.freeze({
  VELOCITY: 'VELOCITY',
  STRUCTURING: 'STRUCTURING',
  RAPID_IN_OUT: 'RAPID_IN_OUT'
});

export const RISK_SEVERITIES = Object.freeze({
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH'
});

export const ALERT_STATUSES = Object.freeze({
  OPEN: 'OPEN',
  IN_CASE: 'IN_CASE',
  DISMISSED: 'DISMISSED',
  CONFIRMED: 'CONFIRMED'
});

export const CASE_STATUSES = Object.freeze({
  OPEN: 'OPEN',
  INVESTIGATING: 'INVESTIGATING',
  CLOSED: 'CLOSED'
});

export const CASE_OUTCOMES = Object.freeze({
  CONFIRMED_FRAUD: 'CONFIRMED_FRAUD',
  FALSE_POSITIVE: 'FALSE_POSITIVE',
  INCONCLUSIVE: 'INCONCLUSIVE'
});

export const CASE_EVENT_TYPES = Object.freeze({
  NOTE: 'NOTE',
  ASSIGNED: 'ASSIGNED',
  STATUS_CHANGE: 'STATUS_CHANGE',
  CLOSED: 'CLOSED'
});

export const SUPPORT_REQUEST_TYPES = Object.freeze({
  TRANSACTION_REVERSAL: 'TRANSACTION_REVERSAL',
  FRAUD_CHECK: 'FRAUD_CHECK',
  KYC_REVIEW: 'KYC_REVIEW',
  LIMIT_INCREASE: 'LIMIT_INCREASE',
  WALLET_UNFREEZE: 'WALLET_UNFREEZE'
});

export const SUPPORT_REQUEST_STATUSES = Object.freeze({
  OPEN: 'OPEN',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED'
});

// Authentication cookie configuration.
export const AUTH_COOKIE_NAME = 'sentinelpay_token';

export const AUTH_TOKEN_EXPIRES_IN = '3h';

export const AUTH_COOKIE_MAX_AGE_MS = 3 * 60 * 60 * 1000; // 3 hours