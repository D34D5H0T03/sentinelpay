-- =====================================================================
-- SentinelPay | 01 Identity and access
--
-- Who can log in and what they are: roles, login accounts, the many-to-many
-- link between them (has_role), account holders (customers and agents) and the
-- agent-only subtype table (ISA).
-- Tables: roles, app_users, user_roles, account_holders, agent_profiles.
-- -- Every foreign key uses the default RESTRICT, so nothing financial can be
-- deleted by cascade (the only exception is the user_roles junction table).
--
-- Depends on: 00_reset_database.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE TABLE roles (
  role_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_name  VARCHAR(30)  NOT NULL,
  PRIMARY KEY (role_id),
  UNIQUE KEY uq_roles_name (role_name)
) ENGINE=InnoDB;

CREATE TABLE app_users (
  user_id        INT UNSIGNED NOT NULL AUTO_INCREMENT,
  phone          VARCHAR(11)  NOT NULL,
  email          VARCHAR(120) NULL,
  password_hash  VARCHAR(255) NOT NULL,
  status         ENUM('ACTIVE','LOCKED','SUSPENDED') NOT NULL DEFAULT 'ACTIVE',
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at  DATETIME     NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_phone (phone),
  UNIQUE KEY uq_users_email (email),
  CONSTRAINT chk_users_phone CHECK (phone REGEXP '^01[3-9][0-9]{8}$')
) ENGINE=InnoDB;

-- Junction table for the M:N relationship has_role
CREATE TABLE user_roles (
  user_id  INT UNSIGNED NOT NULL,
  role_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, role_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES app_users (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles (role_id)     ON DELETE CASCADE
) ENGINE=InnoDB;

-- Supertype: every customer or agent. Staff users have no holder row.
CREATE TABLE account_holders (
  holder_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NOT NULL,
  holder_type    ENUM('CUSTOMER','AGENT') NOT NULL,
  full_name      VARCHAR(100) NOT NULL,
  date_of_birth  DATE         NOT NULL,
  address        VARCHAR(255) NOT NULL,
  kyc_status     ENUM('UNVERIFIED','VERIFIED','REJECTED') NOT NULL DEFAULT 'UNVERIFIED',
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (holder_id),
  UNIQUE KEY uq_holders_user (user_id),
  CONSTRAINT fk_holders_user FOREIGN KEY (user_id) REFERENCES app_users (user_id)
) ENGINE=InnoDB;

-- Subtype (ISA): shares its primary key with account_holders
CREATE TABLE agent_profiles (
  holder_id        INT UNSIGNED NOT NULL,
  agent_code       VARCHAR(20)  NOT NULL,
  outlet_name      VARCHAR(100) NOT NULL,
  district         VARCHAR(50)  NOT NULL,
  commission_rate  DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
  PRIMARY KEY (holder_id),
  UNIQUE KEY uq_agent_code (agent_code),
  CONSTRAINT fk_agent_holder FOREIGN KEY (holder_id) REFERENCES account_holders (holder_id),
  CONSTRAINT chk_agent_commission CHECK (commission_rate BETWEEN 0 AND 1)
) ENGINE=InnoDB;
