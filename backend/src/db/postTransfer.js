import { getConnection } from "../config/db.js";

function isDeadlockError(error) {
  return (
    error?.code === "ER_LOCK_DEADLOCK" ||
    error?.errno === 1213 ||
    (typeof error?.message === "string" &&
      error.message.toLowerCase().includes("deadlock"))
  );
}

async function runPostTransferOnce({
  typeCode,
  userId,
  idempotencyKey,
  sourceRef,
  destRef,
  amount,
  note,
}) {
  const connection = await getConnection();

  try {
    // Execute CALL and read session OUT variables on the exact same connection
    // because @txn_id, @result, and @message are connection-scoped in MySQL.
    await connection.execute(
      "CALL sp_post_transfer(?, ?, ?, ?, ?, ?, ?, @txn_id, @result, @message)",
      [typeCode, userId, idempotencyKey, sourceRef, destRef, amount, note],
    );

    const [rows] = await connection.query(
      "SELECT @txn_id AS txnId, @result AS result, @message AS message",
    );

    const row = rows[0] ?? {};

    return {
      txnId:
        row.txnId !== null && row.txnId !== undefined
          ? Number(row.txnId)
          : null,
      result: row.result ?? "FAILED",
      message: row.message ?? "UNKNOWN_ERROR",
    };
  } finally {
    connection.release();
  }
}

/**
 * Invoke sp_post_transfer outside any caller transaction on one dedicated
 * connection and return { txnId, result, message }.
 *
 * Retries once if the driver surfaces an uncaught deadlock error before the
 * procedure's idempotency row is finalized.
 */
export async function executePostTransfer({
  typeCode,
  userId,
  idempotencyKey,
  sourceRef,
  destRef,
  amount,
  note = null,
}) {
  const params = {
    typeCode,
    userId,
    idempotencyKey,
    sourceRef,
    destRef,
    amount,
    note,
  };

  try {
    return await runPostTransferOnce(params);
  } catch (error) {
    if (isDeadlockError(error)) {
      return runPostTransferOnce(params);
    }

    throw error;
  }
}
