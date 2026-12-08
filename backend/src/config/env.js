import fs from 'node:fs';

function required(name, source) {
  const value = source[name];

  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value.trim();
}

function integer(name, fallback, min, max, source) {
  const raw = source[name] ?? String(fallback);
  const value = Number(raw);

  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid environment variable: ${name}`);
  }

  return value;
}

function boolean(name, fallback, source) {
  const raw = source[name];

  if (typeof raw !== 'string' || raw.trim() === '') {
    return fallback;
  }

  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;

  throw new Error(`Invalid environment variable: ${name} must be 'true' or 'false'`);
}

function optional(name, source) {
  const value = source[name];

  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  return value.trim();
}

/**
 * Parse and validate runtime environment configuration.
 * Enforces strict TLS verification in production when DB_SSL is enabled.
 */
export function buildEnv(source = process.env) {
  const nodeEnv = source.NODE_ENV ?? 'development';

  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV must be development, test, or production');
  }

  const dbTimezone = required('DB_TIMEZONE', source);
  const timezoneMatch = /^([+-])(\d{2}):(\d{2})$/.exec(dbTimezone);

  if (
    !timezoneMatch ||
    Number(timezoneMatch[2]) > 14 ||
    Number(timezoneMatch[3]) > 59 ||
    (Number(timezoneMatch[2]) === 14 && Number(timezoneMatch[3]) !== 0)
  ) {
    throw new Error('DB_TIMEZONE must be a valid offset such as +06:00');
  }

  const jwtSecret = required('JWT_SECRET', source);
  if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes.');
  }

  const dbSsl = boolean('DB_SSL', false, source);
  const dbSslCa = optional('DB_SSL_CA', source);
  const dbSslRejectUnauthorized = boolean('DB_SSL_REJECT_UNAUTHORIZED', true, source);

  if (nodeEnv === 'production' && dbSsl && !dbSslRejectUnauthorized) {
    throw new Error('DB_SSL_REJECT_UNAUTHORIZED cannot be false in production.');
  }

  if (dbSsl && dbSslCa && !fs.existsSync(dbSslCa)) {
    throw new Error(`DB_SSL_CA file not found: ${dbSslCa}`);
  }

  return Object.freeze({
    nodeEnv,

    port: integer('PORT', 3000, 1, 65535, source),
    host: source.HOST ?? '127.0.0.1',

    dbHost: required('DB_HOST', source),
    dbPort: integer('DB_PORT', 3306, 1, 65535, source),
    dbUser: required('DB_USER', source),
    dbPassword: required('DB_PASSWORD', source),
    dbName: required('DB_NAME', source),
    dbTimezone,

    dbSsl,
    dbSslCa,
    dbSslRejectUnauthorized,

    jwtSecret,
  });
}

export const env = buildEnv(process.env);
