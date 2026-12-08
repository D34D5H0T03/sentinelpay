import fs from "node:fs";
import mysql from "mysql2/promise";
import { env } from "./env.js";

export function buildSslConfig(config) {
  if (!config.dbSsl) {
    return undefined;
  }

  const ssl = {
    rejectUnauthorized: config.dbSslRejectUnauthorized,
  };

  if (config.dbSslCa) {
    ssl.ca = fs.readFileSync(config.dbSslCa, "utf8");
  }

  return ssl;
}

const poolSsl = buildSslConfig(env);

// The one MySQL connection pool used by the application.
const pool = mysql.createPool({
  host: env.dbHost,
  port: env.dbPort,
  user: env.dbUser,
  password: env.dbPassword,
  database: env.dbName,
  ...(poolSsl ? { ssl: poolSsl } : {}),

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  // Controls JavaScript date/time conversion.
  timezone: env.dbTimezone,

  // Preserve precision for BIGINT and DECIMAL values.
  supportBigNumbers: true,
  decimalNumbers: false,
});

// A connection needs its MySQL session timezone configured only once.
const initializedConnections = new WeakMap();

// Acquire a connection and ensure its session uses Dhaka time.
export async function getConnection() {
  const connection = await pool.getConnection();

  try {
    let initialization = initializedConnections.get(connection);

    if (!initialization) {
      initialization = connection.query("SET time_zone = ?", [env.dbTimezone]);

      initializedConnections.set(connection, initialization);
    }

    await initialization;

    return connection;
  } catch (error) {
    // A connection with failed initialization should not be reused.
    initializedConnections.delete(connection);
    connection.destroy();

    throw error;
  }
}

// Internal helper: acquire, execute, and release a connection.
async function withConnection(operation) {
  const connection = await getConnection();

  try {
    return await operation(connection);
  } finally {
    connection.release();
  }
}

// Pool-backed database executor.
//
// Repositories use this object just like a transaction connection.
// Both provide execute() and query() methods.
export const db = Object.freeze({
  execute(sql, values = []) {
    return withConnection((connection) => connection.execute(sql, values));
  },

  query(sql, values = []) {
    return withConnection((connection) => connection.query(sql, values));
  },
});

// Close the pool during application shutdown.
export async function closePool() {
  await pool.end();
}
