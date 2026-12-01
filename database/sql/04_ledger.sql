-- =====================================================================
-- SentinelPay | 04 Double-entry ledger
--
-- Ledger accounts (one per wallet plus system accounts), journals (one per
-- completed transaction), immutable debit/credit entries, and transfer_details
-- (who sent to whom). Balances are never stored; they are derived from entries.
-- Tables: ledger_accounts, ledger_journals, ledger_entries, transfer_details.
--
-- Depends on: 02_wallets.sql, 03_transactions.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

-- One ledger account per wallet (created by trigger) plus system accounts.
CREATE TABLE ledger_accounts (
  ledger_account_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  account_kind       ENUM('WALLET','SYSTEM') NOT NULL,
  wallet_id          INT UNSIGNED NULL,
  system_code        VARCHAR(30)  NULL,
  name               VARCHAR(100) NOT NULL,
  allow_negative     TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (ledger_account_id),
  UNIQUE KEY uq_ledger_wallet (wallet_id),
  UNIQUE KEY uq_ledger_system (system_code),
  CONSTRAINT fk_ledger_wallet FOREIGN KEY (wallet_id) REFERENCES wallets (wallet_id),
  CONSTRAINT chk_ledger_kind CHECK (
       (account_kind = 'WALLET' AND wallet_id IS NOT NULL AND system_code IS NULL)
    OR (account_kind = 'SYSTEM' AND wallet_id IS NULL     AND system_code IS NOT NULL))
) ENGINE=InnoDB;

-- One journal per transaction that actually moved money
CREATE TABLE ledger_journals (
  journal_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  transaction_id  BIGINT UNSIGNED NOT NULL,
  status          ENUM('PENDING','POSTED') NOT NULL DEFAULT 'PENDING',
  posted_at       DATETIME     NULL,
  description     VARCHAR(255) NOT NULL,
  PRIMARY KEY (journal_id),
  UNIQUE KEY uq_journal_txn (transaction_id),
  CONSTRAINT fk_journal_txn FOREIGN KEY (transaction_id) REFERENCES transactions (transaction_id),
  CONSTRAINT chk_journal_posted CHECK (
       (status = 'POSTED'  AND posted_at IS NOT NULL)
    OR (status = 'PENDING' AND posted_at IS NULL))
) ENGINE=InnoDB;

-- Immutable debit/credit lines (see 07_triggers.sql)
CREATE TABLE ledger_entries (
  entry_id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  journal_id         BIGINT UNSIGNED NOT NULL,
  ledger_account_id  INT UNSIGNED NOT NULL,
  side               ENUM('DEBIT','CREDIT') NOT NULL,
  amount             DECIMAL(15,2) NOT NULL,
  created_at         DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (entry_id),
  KEY idx_entries_account (ledger_account_id, entry_id),
  KEY idx_entries_journal (journal_id),
  CONSTRAINT fk_entries_journal FOREIGN KEY (journal_id)        REFERENCES ledger_journals (journal_id),
  CONSTRAINT fk_entries_account FOREIGN KEY (ledger_account_id) REFERENCES ledger_accounts (ledger_account_id),
  CONSTRAINT chk_entries_amount CHECK (amount > 0)
) ENGINE=InnoDB;

-- Weak entity: who sent to whom (parties are ledger accounts, so
-- system accounts such as SETTLEMENT can take part)
CREATE TABLE transfer_details (
  transaction_id          BIGINT UNSIGNED NOT NULL,
  source_account_id       INT UNSIGNED NOT NULL,
  destination_account_id  INT UNSIGNED NOT NULL,
  note                    VARCHAR(255) NULL,
  PRIMARY KEY (transaction_id),
  KEY idx_td_source (source_account_id),
  KEY idx_td_dest (destination_account_id),
  CONSTRAINT fk_td_txn    FOREIGN KEY (transaction_id)         REFERENCES transactions (transaction_id),
  CONSTRAINT fk_td_source FOREIGN KEY (source_account_id)      REFERENCES ledger_accounts (ledger_account_id),
  CONSTRAINT fk_td_dest   FOREIGN KEY (destination_account_id) REFERENCES ledger_accounts (ledger_account_id),
  CONSTRAINT chk_td_parties CHECK (source_account_id <> destination_account_id)
) ENGINE=InnoDB;
