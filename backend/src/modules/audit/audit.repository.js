import { mapRow, mapRows } from "../../lib/case.js";

function escapeLikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function parseJsonColumn(value) {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }

  return value;
}

function mapAuditRow(rawRow) {
  const row = mapRow(rawRow);

  return {
    auditId: Number(row.auditId),
    actorUserId: Number(row.actorUserId),
    actorPhone: row.actorPhone ?? null,
    actorName: row.actorName ?? null,
    action: row.action,
    entityType: row.entityType,
    entityId: Number(row.entityId),
    oldValues: parseJsonColumn(row.oldValues),
    newValues: parseJsonColumn(row.newValues),
    createdAt: row.createdAt,
  };
}

// Insert an immutable audit trail entry into audit_logs.
export async function insertAuditLog(
  executor,
  {
    actorUserId,
    action,
    entityType,
    entityId,
    oldValues = null,
    newValues = null,
  },
) {
  const [result] = await executor.execute(
    `INSERT INTO audit_logs
       (actor_user_id, action, entity_type, entity_id, old_values, new_values)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      action,
      entityType,
      entityId,
      oldValues === null ? null : JSON.stringify(oldValues),
      newValues === null ? null : JSON.stringify(newValues),
    ],
  );

  return Number(result.insertId);
}

// Paginated audit log query for admin and auditor inspection.
export async function listAuditLogs(
  executor,
  { action, entityType, entityId, actorUserId, from, to, search, pageSize, offset },
) {
  const conditions = ["1 = 1"];
  const params = [];

  if (action) {
    conditions.push("al.action = ?");
    params.push(action);
  }

  if (entityType) {
    conditions.push("al.entity_type = ?");
    params.push(entityType);
  }

  if (entityId) {
    conditions.push("al.entity_id = ?");
    params.push(entityId);
  }

  if (actorUserId) {
    conditions.push("al.actor_user_id = ?");
    params.push(actorUserId);
  }

  if (from) {
    conditions.push("al.created_at >= CONCAT(?, ' 00:00:00')");
    params.push(from);
  }

  if (to) {
    conditions.push("al.created_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(to);
  }

  if (search) {
    const likePattern = `%${escapeLikePattern(search)}%`;
    conditions.push(
      `(al.action LIKE ? ESCAPE '\\\\'
        OR al.entity_type LIKE ? ESCAPE '\\\\'
        OR CAST(al.entity_id AS CHAR) LIKE ? ESCAPE '\\\\'
        OR u.phone LIKE ? ESCAPE '\\\\'
        OR COALESCE(h.full_name, u.email, '') LIKE ? ESCAPE '\\\\')`,
    );
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  const whereClause = conditions.join(" AND ");

  const fromAndJoins = `
    FROM audit_logs al
    JOIN app_users u
      ON u.user_id = al.actor_user_id
    LEFT JOIN account_holders h
      ON h.user_id = u.user_id
  `;

  const [countRows] = await executor.execute(
    `SELECT COUNT(*) AS total
     ${fromAndJoins}
     WHERE ${whereClause}`,
    params,
  );

  const total = Number(countRows[0].total);

  if (total === 0) {
    return { items: [], total: 0 };
  }

  const [rows] = await executor.execute(
    `SELECT
       al.audit_id,
       al.actor_user_id,
       u.phone AS actor_phone,
       COALESCE(h.full_name, u.email, u.phone) AS actor_name,
       al.action,
       al.entity_type,
       al.entity_id,
       al.old_values,
       al.new_values,
       al.created_at
     ${fromAndJoins}
     WHERE ${whereClause}
     ORDER BY al.created_at DESC, al.audit_id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset],
  );

  return {
    items: rows.map(mapAuditRow),
    total,
  };
}
