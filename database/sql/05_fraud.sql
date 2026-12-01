-- =====================================================================
-- SentinelPay | 05 Fraud detection
--
-- Configurable risk rules and their parameters (weak entity), alerts raised by
-- the rules, investigation cases and the case event timeline.
-- Tables: risk_rules, risk_rule_params, fraud_cases, risk_alerts, case_events.
--
-- Depends on: 01_identity.sql, 02_wallets.sql, 03_transactions.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE risk_rules (
  rule_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  rule_code    VARCHAR(30)  NOT NULL,
  description  VARCHAR(255) NOT NULL,
  severity     ENUM('LOW','MEDIUM','HIGH') NOT NULL,
  is_active    TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (rule_id),
  UNIQUE KEY uq_rules_code (rule_code)
) ENGINE=InnoDB;

-- Weak entity: parameters belong to one rule
CREATE TABLE risk_rule_params (
  rule_id      INT UNSIGNED NOT NULL,
  param_name   VARCHAR(40)  NOT NULL,
  param_value  VARCHAR(100) NOT NULL,
  PRIMARY KEY (rule_id, param_name),
  CONSTRAINT fk_params_rule FOREIGN KEY (rule_id) REFERENCES risk_rules (rule_id)
) ENGINE=InnoDB;

CREATE TABLE fraud_cases (
  case_id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_no              VARCHAR(20)  NOT NULL,
  assigned_analyst_id  INT UNSIGNED NULL,
  status               ENUM('OPEN','INVESTIGATING','CLOSED') NOT NULL DEFAULT 'OPEN',
  outcome              ENUM('CONFIRMED_FRAUD','FALSE_POSITIVE','INCONCLUSIVE') NULL,
  opened_at            DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at            DATETIME     NULL,
  PRIMARY KEY (case_id),
  UNIQUE KEY uq_cases_no (case_no),
  CONSTRAINT fk_cases_analyst FOREIGN KEY (assigned_analyst_id) REFERENCES app_users (user_id),
  CONSTRAINT chk_cases_closed CHECK (
       (status = 'CLOSED' AND outcome IS NOT NULL AND closed_at IS NOT NULL)
    OR (status <> 'CLOSED' AND outcome IS NULL AND closed_at IS NULL))
) ENGINE=InnoDB;

CREATE TABLE risk_alerts (
  alert_id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  rule_id                   INT UNSIGNED NOT NULL,
  wallet_id                 INT UNSIGNED NOT NULL,
  triggering_transaction_id BIGINT UNSIGNED NULL,
  case_id                   INT UNSIGNED NULL,
  window_start              DATETIME     NOT NULL,
  window_end                DATETIME     NOT NULL,
  status                    ENUM('OPEN','IN_CASE','DISMISSED','CONFIRMED') NOT NULL DEFAULT 'OPEN',
  details                   VARCHAR(500) NULL,
  created_at                DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (alert_id),
  UNIQUE KEY uq_alert_dedupe (rule_id, wallet_id, window_start),   -- no duplicate alerts for the same window
  KEY idx_alert_status (status),
  KEY idx_alert_wallet (wallet_id, created_at),
  CONSTRAINT fk_alert_rule   FOREIGN KEY (rule_id)   REFERENCES risk_rules (rule_id),
  CONSTRAINT fk_alert_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (wallet_id),
  CONSTRAINT fk_alert_txn    FOREIGN KEY (triggering_transaction_id) REFERENCES transactions (transaction_id),
  CONSTRAINT fk_alert_case   FOREIGN KEY (case_id)   REFERENCES fraud_cases (case_id),
  CONSTRAINT chk_alert_window CHECK (window_end >= window_start)
) ENGINE=InnoDB;

CREATE TABLE case_events (
  event_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  case_id        INT UNSIGNED NOT NULL,
  actor_user_id  INT UNSIGNED NOT NULL,
  event_type     ENUM('NOTE','ASSIGNED','STATUS_CHANGE','CLOSED') NOT NULL,
  body           TEXT         NOT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id),
  KEY idx_events_case (case_id, created_at),
  CONSTRAINT fk_events_case  FOREIGN KEY (case_id)       REFERENCES fraud_cases (case_id),
  CONSTRAINT fk_events_actor FOREIGN KEY (actor_user_id) REFERENCES app_users (user_id)
) ENGINE=InnoDB;
