-- =====================================================================
-- SentinelPay | 07 Triggers
--
-- Rules that plain constraints cannot express:
--  - ledger entries are append-only; entries only go into a PENDING journal
--  - a journal can only be POSTED when debits equal credits (>= 2 lines)
--  - transactions: money fields are immutable, status follows a state machine,
--    status history is written automatically
--  - every wallet automatically gets one ledger account
--  - wallet type must match the holder type; agent profiles need an AGENT holder
--  - the audit log is append-only
--
-- Depends on: 01 to 06 (all tables)
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

DELIMITER $$

-- ---- 1. Ledger entries are append-only ---------------------------------
CREATE TRIGGER trg_entries_bu BEFORE UPDATE ON ledger_entries FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_entries are immutable: post a reversal instead';
END$$

CREATE TRIGGER trg_entries_bd BEFORE DELETE ON ledger_entries FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ledger_entries are immutable: post a reversal instead';
END$$

-- Entries may only be added while their journal is still PENDING
CREATE TRIGGER trg_entries_bi BEFORE INSERT ON ledger_entries FOR EACH ROW
BEGIN
  DECLARE v_status VARCHAR(10);
  SELECT status INTO v_status FROM ledger_journals WHERE journal_id = NEW.journal_id;
  IF v_status IS NULL OR v_status <> 'PENDING' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Entries can only be added to a PENDING journal';
  END IF;
END$$

-- ---- 2. Journals: balance check on posting, immutable once posted ------
CREATE TRIGGER trg_journal_bu BEFORE UPDATE ON ledger_journals FOR EACH ROW
BEGIN
  DECLARE v_debit  DECIMAL(15,2);
  DECLARE v_credit DECIMAL(15,2);
  DECLARE v_lines  INT;
  IF OLD.status = 'POSTED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A posted journal is immutable';
  END IF;
  IF NEW.transaction_id <> OLD.transaction_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A journal cannot be moved to another transaction';
  END IF;
  IF NEW.status = 'POSTED' THEN
    SELECT COALESCE(SUM(CASE WHEN side = 'DEBIT'  THEN amount END), 0),
           COALESCE(SUM(CASE WHEN side = 'CREDIT' THEN amount END), 0),
           COUNT(*)
      INTO v_debit, v_credit, v_lines
      FROM ledger_entries WHERE journal_id = OLD.journal_id;
    IF v_lines < 2 OR v_debit <> v_credit THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journal is not balanced: total debits must equal total credits';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_journal_bd BEFORE DELETE ON ledger_journals FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Journals cannot be deleted';
END$$

-- ---- 3. Transactions: protect money fields, enforce state machine ------
CREATE TRIGGER trg_txn_bu BEFORE UPDATE ON transactions FOR EACH ROW
BEGIN
  IF NEW.amount <> OLD.amount OR NEW.fee_amount <> OLD.fee_amount
     OR NEW.type_id <> OLD.type_id OR NEW.reference_no <> OLD.reference_no
     OR NEW.initiated_by_user_id <> OLD.initiated_by_user_id
     OR NOT (NEW.reversal_of_transaction_id <=> OLD.reversal_of_transaction_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Financial fields of a transaction are immutable';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'INITIATED' AND NEW.status IN ('COMPLETED','FAILED'))
    OR (OLD.status = 'COMPLETED' AND NEW.status = 'REVERSED')) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Illegal transaction status change';
  END IF;
END$$

CREATE TRIGGER trg_txn_bd BEFORE DELETE ON transactions FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Transactions cannot be deleted';
END$$

-- Automatic status history
CREATE TRIGGER trg_txn_ai AFTER INSERT ON transactions FOR EACH ROW
BEGIN
  INSERT INTO transaction_status_history (transaction_id, from_status, to_status)
  VALUES (NEW.transaction_id, NULL, NEW.status);
END$$

CREATE TRIGGER trg_txn_au AFTER UPDATE ON transactions FOR EACH ROW
BEGIN
  IF NEW.status <> OLD.status THEN
    INSERT INTO transaction_status_history (transaction_id, from_status, to_status, reason)
    VALUES (NEW.transaction_id, OLD.status, NEW.status, NEW.failure_reason);
  END IF;
END$$

-- ---- 4. Wallets ---------------------------------------------------------
-- A wallet type is only allowed for its matching holder type
CREATE TRIGGER trg_wallets_bi BEFORE INSERT ON wallets FOR EACH ROW
BEGIN
  DECLARE v_holder_type  VARCHAR(10);
  DECLARE v_allowed_type VARCHAR(10);
  SELECT holder_type INTO v_holder_type FROM account_holders WHERE holder_id = NEW.holder_id;
  SELECT allowed_holder_type INTO v_allowed_type FROM wallet_types WHERE wallet_type_id = NEW.wallet_type_id;
  IF v_holder_type IS NULL OR v_allowed_type IS NULL OR v_holder_type <> v_allowed_type THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This wallet type is not allowed for this holder type';
  END IF;
END$$

-- Every wallet automatically gets exactly one ledger account
CREATE TRIGGER trg_wallets_ai AFTER INSERT ON wallets FOR EACH ROW
BEGIN
  INSERT INTO ledger_accounts (account_kind, wallet_id, name, allow_negative)
  VALUES ('WALLET', NEW.wallet_id, CONCAT('Wallet ', NEW.wallet_no), 0);
END$$

-- ---- 5. Agent profile only for AGENT holders ----------------------------
CREATE TRIGGER trg_agent_bi BEFORE INSERT ON agent_profiles FOR EACH ROW
BEGIN
  DECLARE v_type VARCHAR(10);
  SELECT holder_type INTO v_type FROM account_holders WHERE holder_id = NEW.holder_id;
  IF v_type IS NULL OR v_type <> 'AGENT' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An agent profile requires holder_type = AGENT';
  END IF;
END$$

-- ---- 6. Audit log is append-only ----------------------------------------
CREATE TRIGGER trg_audit_bu BEFORE UPDATE ON audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs are append-only';
END$$

CREATE TRIGGER trg_audit_bd BEFORE DELETE ON audit_logs FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs are append-only';
END$$

DELIMITER ;
