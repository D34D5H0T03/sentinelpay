import { getConnection } from '../config/db.js';

export async function withTransaction(callback) {
  const connection = await getConnection();

  let transactionStarted = false;

  try {
    // Begin
    await connection.beginTransaction();
    transactionStarted = true;

    // Execute 
    const result = await callback(connection);

    // Commit
    await connection.commit();
    transactionStarted = false;

    return result;

  } catch (error) {
    // Undo all changes if something failed
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('Database rollback failed:', rollbackError);
      }
    }

    throw error;

  } finally {
    // Always return the connection to the pool
    connection.release();
  }
}