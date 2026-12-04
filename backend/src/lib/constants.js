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

// Authentication cookie configuration.
export const AUTH_COOKIE_NAME = 'sentinelpay_token';

export const AUTH_TOKEN_EXPIRES_IN = '3h';

export const AUTH_COOKIE_MAX_AGE_MS = 3 * 60 * 60 * 1000; // 3 hours