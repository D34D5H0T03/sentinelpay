-- =====================================================================
-- SentinelPay | 06 Audit log
--
-- Append-only record of administrative actions (who changed what, old and new values).
-- Tables: audit_logs.
--
-- Depends on: 01_identity.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE audit_logs (
  audit_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_user_id  INT UNSIGNED NOT NULL,
  action         VARCHAR(50)  NOT NULL,
  entity_type    VARCHAR(50)  NOT NULL,
  entity_id      BIGINT UNSIGNED NOT NULL,
  old_values     JSON         NULL,
  new_values     JSON         NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (audit_id),
  KEY idx_audit_entity (entity_type, entity_id),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id) REFERENCES app_users (user_id)
) ENGINE=InnoDB;
