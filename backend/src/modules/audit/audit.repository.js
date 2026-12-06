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
