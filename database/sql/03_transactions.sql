-- =====================================================================
-- SentinelPay | 03 Transactions and fees
--
-- The business record of every request, including failed ones. A transaction
-- says what was asked and what happened; the ledger (04) says which accounts
-- actually gained or lost money.
-- Tables: transaction_types, transactions, transaction_status_history, fee_rules.
--
-- Depends on: 01_identity.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE transaction_types (
  type_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code     VARCHAR(30)  NOT NULL,
  name     VARCHAR(60)  NOT NULL,
  PRIMARY KEY (type_id),
  UNIQUE KEY uq_txn_types_code (code)
) ENGINE=InnoDB;

CREATE TABLE transactions (
  transaction_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  reference_no              VARCHAR(40)  NOT NULL,
  type_id                   INT UNSIGNED NOT NULL,
  initiated_by_user_id      INT UNSIGNED NOT NULL,
  idempotency_key           VARCHAR(64)  NOT NULL,
  status                    ENUM('INITIATED','COMPLETED','FAILED','REVERSED') NOT NULL DEFAULT 'INITIATED',
  amount                    DECIMAL(15,2) NOT NULL,
  fee_amount                DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  failure_reason            VARCHAR(255) NULL,
  reversal_of_transaction_id BIGINT UNSIGNED NULL,
  created_at                DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at              DATETIME     NULL,
  PRIMARY KEY (transaction_id),
  UNIQUE KEY uq_txn_reference (reference_no),
  UNIQUE KEY uq_txn_idempotency (initiated_by_user_id, idempotency_key),
  UNIQUE KEY uq_txn_reversal (reversal_of_transaction_id),   -- a transaction is reversed at most once
  KEY idx_txn_status_completed (status, completed_at),
  CONSTRAINT fk_txn_type      FOREIGN KEY (type_id) REFERENCES transaction_types (type_id),
  CONSTRAINT fk_txn_user      FOREIGN KEY (initiated_by_user_id) REFERENCES app_users (user_id),
  CONSTRAINT fk_txn_reversal  FOREIGN KEY (reversal_of_transaction_id) REFERENCES transactions (transaction_id),
  CONSTRAINT chk_txn_amount   CHECK (amount > 0),
  CONSTRAINT chk_txn_fee      CHECK (fee_amount >= 0),
  CONSTRAINT chk_txn_failed   CHECK (status <> 'FAILED' OR failure_reason IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE transaction_status_history (
  history_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  transaction_id  BIGINT UNSIGNED NOT NULL,
  from_status     VARCHAR(20)  NULL,
  to_status       VARCHAR(20)  NOT NULL,
  changed_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reason          VARCHAR(255) NULL,
  PRIMARY KEY (history_id),
  KEY idx_hist_txn (transaction_id, changed_at),
  CONSTRAINT fk_hist_txn FOREIGN KEY (transaction_id) REFERENCES transactions (transaction_id)
) ENGINE=InnoDB;

CREATE TABLE fee_rules (
  fee_rule_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  type_id         INT UNSIGNED NOT NULL,
  min_amount      DECIMAL(15,2) NOT NULL,
  max_amount      DECIMAL(15,2) NOT NULL,
  fee_flat        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
  fee_percent     DECIMAL(6,5)  NOT NULL DEFAULT 0.00000,   -- 0.01850 = 1.85 %
  effective_from  DATE         NOT NULL,
  effective_to    DATE         NULL,
  PRIMARY KEY (fee_rule_id),
  KEY idx_fee_type (type_id, effective_from),
  CONSTRAINT fk_fee_type FOREIGN KEY (type_id) REFERENCES transaction_types (type_id),
  CONSTRAINT chk_fee_range CHECK (min_amount >= 0 AND max_amount >= min_amount),
  CONSTRAINT chk_fee_values CHECK (fee_flat >= 0 AND fee_percent >= 0),
  CONSTRAINT chk_fee_dates CHECK (effective_to IS NULL OR effective_to > effective_from)
) ENGINE=InnoDB;
