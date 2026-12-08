-- =====================================================================
-- SentinelPay | 06 Customer support requests
--
-- Structured non-messaging customer requests routed to Admin or Fraud Analysts
-- (reversal requests, fraud checks, KYC review, limit increases, unfreeze).
-- Tables: support_requests.
--
-- Depends on: 01_identity.sql, 02_wallets.sql, 03_transactions.sql, 05_fraud.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE support_requests (
  request_id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  request_no              VARCHAR(20)     NOT NULL,
  requester_user_id       INT UNSIGNED    NOT NULL,
  holder_id               INT UNSIGNED    NOT NULL,
  request_type            ENUM(
                            'TRANSACTION_REVERSAL',
                            'FRAUD_CHECK',
                            'KYC_REVIEW',
                            'LIMIT_INCREASE',
                            'WALLET_UNFREEZE'
                          ) NOT NULL,
  status                  ENUM('OPEN','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  wallet_id               INT UNSIGNED    NULL,
  transaction_id          BIGINT UNSIGNED NULL,
  limit_type              ENUM('PER_TXN','DAILY','MONTHLY') NULL,
  requested_amount        DECIMAL(14,2)   NULL,
  reason                  VARCHAR(500)    NOT NULL,
  reviewed_by_user_id     INT UNSIGNED    NULL,
  resolution_note         VARCHAR(500)    NULL,
  linked_case_id          INT UNSIGNED    NULL,
  linked_reversal_txn_id  BIGINT UNSIGNED NULL,
  created_at              DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at             DATETIME        NULL,
  PRIMARY KEY (request_id),
  UNIQUE KEY uq_support_request_no (request_no),
  KEY idx_support_requester_status (requester_user_id, status, created_at),
  KEY idx_support_queue (status, request_type, created_at),
  CONSTRAINT fk_support_requester  FOREIGN KEY (requester_user_id)      REFERENCES app_users (user_id),
  CONSTRAINT fk_support_holder     FOREIGN KEY (holder_id)              REFERENCES account_holders (holder_id),
  CONSTRAINT fk_support_wallet     FOREIGN KEY (wallet_id)              REFERENCES wallets (wallet_id),
  CONSTRAINT fk_support_txn        FOREIGN KEY (transaction_id)         REFERENCES transactions (transaction_id),
  CONSTRAINT fk_support_reviewer   FOREIGN KEY (reviewed_by_user_id)    REFERENCES app_users (user_id),
  CONSTRAINT fk_support_case       FOREIGN KEY (linked_case_id)         REFERENCES fraud_cases (case_id),
  CONSTRAINT fk_support_rev_txn    FOREIGN KEY (linked_reversal_txn_id) REFERENCES transactions (transaction_id),
  CONSTRAINT chk_support_req_amt   CHECK (requested_amount IS NULL OR requested_amount > 0),
  CONSTRAINT chk_support_limit_req CHECK (
       (request_type = 'LIMIT_INCREASE' AND wallet_id IS NOT NULL AND limit_type IS NOT NULL AND requested_amount IS NOT NULL)
    OR (request_type <> 'LIMIT_INCREASE' AND limit_type IS NULL AND requested_amount IS NULL)
  ),
  CONSTRAINT chk_support_resolved  CHECK (
       (status IN ('APPROVED','REJECTED') AND reviewed_by_user_id IS NOT NULL AND resolved_at IS NOT NULL AND resolution_note IS NOT NULL)
    OR (status = 'CANCELLED' AND resolved_at IS NOT NULL)
    OR (status = 'OPEN' AND reviewed_by_user_id IS NULL AND resolved_at IS NULL AND resolution_note IS NULL)
  )
) ENGINE=InnoDB;
