-- =====================================================================
-- SentinelPay | 02 Wallets
--
-- Wallet types, wallets, per-wallet limits (weak entity) and saved beneficiaries.
-- A holder can own several wallets; each wallet gets its own ledger account
-- automatically (trigger in 07_triggers.sql).
-- Tables: wallet_types, wallets, global_wallet_limits, wallet_limits, wallet_self_limits, beneficiaries.
--
-- Depends on: 01_identity.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE wallet_types (
  wallet_type_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code                 VARCHAR(30)  NOT NULL,
  name                 VARCHAR(60)  NOT NULL,
  allowed_holder_type  ENUM('CUSTOMER','AGENT') NOT NULL,
  PRIMARY KEY (wallet_type_id),
  UNIQUE KEY uq_wallet_types_code (code)
) ENGINE=InnoDB;

CREATE TABLE wallets (
  wallet_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  holder_id       INT UNSIGNED NOT NULL,
  wallet_type_id  INT UNSIGNED NOT NULL,
  wallet_no       VARCHAR(20)  NOT NULL,
  label           VARCHAR(50)  NOT NULL DEFAULT 'Main',
  status          ENUM('ACTIVE','FROZEN','CLOSED') NOT NULL DEFAULT 'ACTIVE',
  opened_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  closed_at       DATETIME     NULL,
  PRIMARY KEY (wallet_id),
  UNIQUE KEY uq_wallets_no (wallet_no),
  KEY idx_wallets_holder (holder_id),
  CONSTRAINT fk_wallets_holder FOREIGN KEY (holder_id)      REFERENCES account_holders (holder_id),
  CONSTRAINT fk_wallets_type   FOREIGN KEY (wallet_type_id) REFERENCES wallet_types (wallet_type_id),
  CONSTRAINT chk_wallets_closed CHECK (closed_at IS NULL OR closed_at >= opened_at)
) ENGINE=InnoDB;

-- Global default limits per customer KYC tier (PER_TXN, DAILY, MONTHLY)
CREATE TABLE global_wallet_limits (
  kyc_status         ENUM('UNVERIFIED','VERIFIED','REJECTED') NOT NULL,
  limit_type         ENUM('PER_TXN','DAILY','MONTHLY') NOT NULL,
  max_amount         DECIMAL(15,2) NOT NULL,
  updated_by_user_id INT UNSIGNED  NULL,
  updated_at         DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (kyc_status, limit_type),
  CONSTRAINT fk_global_limits_actor  FOREIGN KEY (updated_by_user_id) REFERENCES app_users (user_id),
  CONSTRAINT chk_global_limits_amt   CHECK (max_amount > 0)
) ENGINE=InnoDB;

-- Weak entity: admin per-wallet scheduled overrides
CREATE TABLE wallet_limits (
  wallet_id       INT UNSIGNED NOT NULL,
  limit_type      ENUM('PER_TXN','DAILY','MONTHLY') NOT NULL,
  effective_from  DATE         NOT NULL,
  max_amount      DECIMAL(15,2) NOT NULL,
  effective_to    DATE         NULL,
  PRIMARY KEY (wallet_id, limit_type, effective_from),
  CONSTRAINT fk_limits_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (wallet_id),
  CONSTRAINT chk_limits_amount CHECK (max_amount > 0),
  CONSTRAINT chk_limits_dates  CHECK (effective_to IS NULL OR effective_to > effective_from)
) ENGINE=InnoDB;

-- Weak entity: customer-defined self-limits (enforced <= global/admin ceiling at runtime)
CREATE TABLE wallet_self_limits (
  wallet_id   INT UNSIGNED NOT NULL,
  limit_type  ENUM('PER_TXN','DAILY','MONTHLY') NOT NULL,
  max_amount  DECIMAL(15,2) NOT NULL,
  updated_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (wallet_id, limit_type),
  CONSTRAINT fk_self_limits_wallet  FOREIGN KEY (wallet_id) REFERENCES wallets (wallet_id),
  CONSTRAINT chk_self_limits_amount CHECK (max_amount > 0)
) ENGINE=InnoDB;

CREATE TABLE beneficiaries (
  beneficiary_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_holder_id     INT UNSIGNED NOT NULL,
  beneficiary_wallet_id INT UNSIGNED NOT NULL,
  nickname            VARCHAR(50)  NOT NULL,
  created_at          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (beneficiary_id),
  UNIQUE KEY uq_beneficiary (owner_holder_id, beneficiary_wallet_id),
  CONSTRAINT fk_ben_owner  FOREIGN KEY (owner_holder_id)       REFERENCES account_holders (holder_id),
  CONSTRAINT fk_ben_wallet FOREIGN KEY (beneficiary_wallet_id) REFERENCES wallets (wallet_id)
) ENGINE=InnoDB;
