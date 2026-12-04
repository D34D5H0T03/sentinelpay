import { getConnection } from '../config/db.js';

export async function withTransaction(callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('withTransaction requires a callback function.');
  }

  const connection = await getConnection();

  let transactionStarted = false;
  let destroyConnection = false;

  try {
    // Start the database transaction.
    await connection.beginTransaction();
    transactionStarted = true;

    // Execute all database operations using this connection.
    const result = await callback(connection);

    // Save all changes if everything succeeded.
    await connection.commit();
    transactionStarted = false;

    return result;

  } catch (error) {
    // Undo changes if something failed.
    if (transactionStarted) {
      try {
        await connection.rollback();
        transactionStarted = false;

      } catch (rollbackError) {
        // A connection with uncertain transaction state must not be reused.
        destroyConnection = true;

        console.error('Database rollback failed:', rollbackError);
      }
    }

    // Preserve the original error for the central error handler.
    throw error;

  } finally {
    if (destroyConnection) {
      connection.destroy();
    } else {
      connection.release();
    }
  }
}