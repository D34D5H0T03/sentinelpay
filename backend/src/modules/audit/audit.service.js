import { db } from "../../config/db.js";
import { buildPagination, getPagination } from "../../lib/pagination.js";

import {
  insertAuditLog,
  listAuditLogs as listAuditLogsRepo,
} from "./audit.repository.js";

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

// Paginated audit trail for ADMIN and AUDITOR roles.
export async function listAuditLogs(query, conn = db) {
  const { page, pageSize, offset } = getPagination(query);

  const { items, total } = await listAuditLogsRepo(conn, {
    action: query.action,
    entityType: query.entityType,
    entityId: query.entityId,
    actorUserId: query.actorUserId,
    from: query.from,
    to: query.to,
    search: query.search,
    pageSize,
    offset,
  });

  return buildPagination(items, page, pageSize, total);
}

// Fetch the most recent audit entries (used by admin dashboard).
export async function listLatestAuditLogs(limit = 5, conn = db) {
  const { items } = await listAuditLogsRepo(conn, {
    pageSize: limit,
    offset: 0,
  });

  return items;
}
