import mysql from 'mysql2/promise';
import { env } from './env.js';

// Create a reusable connection pool.
const pool = mysql.createPool({
  host: env.dbHost,
  port: env.dbPort,
  user: env.dbUser,
  password: env.dbPassword,
  database: env.dbName,

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  timezone: env.dbTimezone,

  supportBigNumbers: true,
  decimalNumbers: false
});

// Tracks which connections have received their timezone configuration.
const initializedConnections = new WeakMap();

export async function getConnection() {
  const connection = await pool.getConnection();

  try {
    let initialization = initializedConnections.get(connection);

    // Initialize a connection only once.
    if (!initialization) {
      initialization = connection.query(
        'SET time_zone = ?',
        [env.dbTimezone]
      );

      initializedConnections.set(connection, initialization);
    }

    await initialization;

    return connection;
  } catch (error) {
    // Don't return a connection with failed initialization to the pool.
    connection.destroy();
    throw error;
  }
}

// Execute a query and automatically release the connection.
export async function query(sql, values = []) {
  const connection = await getConnection();

  try {
    const [rows] = await connection.execute(sql, values);
    return rows;
  } finally {
    connection.release();
  }
}

// Close all connections when the application shuts down.
export async function closePool() {
  await pool.end();
}