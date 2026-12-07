import { db } from "../../config/db.js";
import { insertAuditLog } from "./audit.repository.js";

/**
 * Record an append-only audit entry. When called inside withTransaction,
 * pass the transaction's conn so the audit row commits or rolls back atomically
 * with the audited mutation.
 */
export async function recordAudit(
  conn,
  {
    actorUserId,
    action,
    entityType,
    entityId,
    oldValues = null,
    newValues = null,
  },
) {
  const executor = conn ?? db;

  return insertAuditLog(executor, {
    actorUserId,
    action,
    entityType,
    entityId,
    oldValues,
    newValues,
  });
}
