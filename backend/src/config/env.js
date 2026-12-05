const NODE_ENV = process.env.NODE_ENV ?? 'development'; // defaults to development

// checks deployment mode
if (!['development', 'test', 'production'].includes(NODE_ENV)) {
  throw new Error('NODE_ENV must be development, test, or production');
}

// checks .env file
function required(name) {
  const value = process.env[name];

  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value.trim();
}

// validates ints
function integer(name, fallback, min, max) {
  const raw = process.env[name] ?? String(fallback);
  const value = Number(raw);

  if (
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`Invalid environment variable: ${name}`);
  }

  return value;
}

// Validate MySQL's timezone offset.
const DB_TIMEZONE = required('DB_TIMEZONE');

const timezoneMatch = /^([+-])(\d{2}):(\d{2})$/.exec(DB_TIMEZONE);

if (
  !timezoneMatch ||
  Number(timezoneMatch[2]) > 14 ||
  Number(timezoneMatch[3]) > 59 ||
  (Number(timezoneMatch[2]) === 14 && Number(timezoneMatch[3]) !== 0)
) {
  throw new Error('DB_TIMEZONE must be a valid offset such as +06:00');
}

// JWT secret for tokens
const JWT_SECRET = required('JWT_SECRET');

if (Buffer.byteLength(JWT_SECRET, 'utf8') < 32) {
  throw new Error('JWT_SECRET must contain at least 32 bytes.');
}

// Export one centralized configuration object.
export const env = Object.freeze({
  nodeEnv: NODE_ENV,

  port: integer('PORT', 3000, 1, 65535),
  host: process.env.HOST ?? '127.0.0.1',

  dbHost: required('DB_HOST'),
  dbPort: integer('DB_PORT', 3306, 1, 65535),
  dbUser: required('DB_USER'),
  dbPassword: required('DB_PASSWORD'),
  dbName: required('DB_NAME'),
  dbTimezone: DB_TIMEZONE,

  jwtSecret: JWT_SECRET
});