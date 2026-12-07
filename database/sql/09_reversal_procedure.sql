-- =====================================================================
-- SentinelPay | 09b Reversal procedure: atomic administrative reversal
--
-- sp_reverse_transaction posts a new REVERSAL transaction whose journal entries
-- invert the original COMPLETED transaction (including refunding any fee from
-- FEE_REVENUE), transitions the original transaction to REVERSED, and writes
-- the TRANSACTION_REVERSED audit row in the same database transaction.
-- Business failures roll back cleanly without creating a REVERSAL row so
-- retries remain possible once blocking conditions (such as funds) clear.
--
-- Depends on: 01 to 09
-- Run order:  runs after 09_procedures.sql and before 10_reference_data.sql
-- =====================================================================

USE sentinelpay;

DROP PROCEDURE IF EXISTS sp_reverse_transaction;

DELIMITER $$

CREATE PROCEDURE sp_reverse_transaction(
  IN  p_original_txn_id BIGINT UNSIGNED,
  IN  p_admin_user_id   INT UNSIGNED,
  IN  p_reason          VARCHAR(255),
  OUT p_reversal_txn_id BIGINT UNSIGNED,
  OUT p_result          VARCHAR(20),
  OUT p_message         VARCHAR(255)
)
proc: BEGIN
  DECLARE v_status        VARCHAR(20)     DEFAULT NULL;
  DECLARE v_type_code     VARCHAR(30)     DEFAULT NULL;
  DECLARE v_ref           VARCHAR(40)     DEFAULT NULL;
  DECLARE v_amount        DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_fee           DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_src_acct      INT UNSIGNED    DEFAULT NULL;  -- original source (receives funds back)
  DECLARE v_dst_acct      INT UNSIGNED    DEFAULT NULL;  -- original destination (returns funds)
  DECLARE v_dst_neg       TINYINT         DEFAULT NULL;
  DECLARE v_orig_journal  BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_rev_type_id   INT UNSIGNED    DEFAULT NULL;
  DECLARE v_balance       DECIMAL(15,2)   DEFAULT 0.00;
  DECLARE v_locked        INT             DEFAULT 0;
  DECLARE v_rev_txn       BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_journal       BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_clean_reason  VARCHAR(255)    DEFAULT NULL;
  DECLARE v_msg           VARCHAR(255)    DEFAULT NULL;

  -- Roll back completely on any failure; nothing is written for a rejected reversal.
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    GET DIAGNOSTICS CONDITION 1 v_msg = MESSAGE_TEXT;
    ROLLBACK;
    SET p_reversal_txn_id = NULL, p_result = 'FAILED', p_message = v_msg;
  END;

  SET v_clean_reason = TRIM(COALESCE(p_reason, ''));
  IF CHAR_LENGTH(v_clean_reason) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'REASON_REQUIRED';
  END IF;

  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  START TRANSACTION;

  -- Lock only the target transactions row to serialize concurrent reversal attempts.
  SELECT t.status,
         tt.code,
         t.reference_no,
         t.amount,
         t.fee_amount,
         d.source_account_id,
         d.destination_account_id,
         orig_j.journal_id
    INTO v_status,
         v_type_code,
         v_ref,
         v_amount,
         v_fee,
         v_src_acct,
         v_dst_acct,
         v_orig_journal
    FROM transactions t
    JOIN transaction_types tt
      ON tt.type_id = t.type_id
    LEFT JOIN transfer_details d
      ON d.transaction_id = t.transaction_id
    LEFT JOIN ledger_journals orig_j
      ON orig_j.transaction_id = t.transaction_id
     AND orig_j.status = 'POSTED'
   WHERE t.transaction_id = p_original_txn_id
   FOR UPDATE OF t;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ORIGINAL_NOT_FOUND';
  END IF;
  IF v_status = 'REVERSED' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'ALREADY_REVERSED';
  END IF;
  IF v_status <> 'COMPLETED' OR v_type_code = 'REVERSAL'
     OR v_src_acct IS NULL OR v_dst_acct IS NULL OR v_orig_journal IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'NOT_REVERSIBLE';
  END IF;

  -- Lock both party accounts in ascending ID order, matching sp_post_transfer.
  SELECT COUNT(*) INTO v_locked
    FROM ledger_accounts
   WHERE ledger_account_id IN (v_src_acct, v_dst_acct)
   FOR UPDATE;

  -- Original recipient must still hold enough balance if negative balances are disallowed.
  SELECT allow_negative
    INTO v_dst_neg
    FROM ledger_accounts
   WHERE ledger_account_id = v_dst_acct;

  SELECT COALESCE(SUM(CASE side WHEN 'CREDIT' THEN amount ELSE -amount END), 0)
    INTO v_balance
    FROM ledger_entries
   WHERE ledger_account_id = v_dst_acct;

  IF v_dst_neg = 0 AND v_balance < v_amount THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'REVERSAL_INSUFFICIENT_FUNDS';
  END IF;

  SELECT type_id INTO v_rev_type_id
    FROM transaction_types
   WHERE code = 'REVERSAL';

  INSERT INTO transactions (
    reference_no,
    type_id,
    initiated_by_user_id,
    idempotency_key,
    amount,
    fee_amount,
    reversal_of_transaction_id
  )
  VALUES (
    CONCAT('TX-', UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 16))),
    v_rev_type_id,
    p_admin_user_id,
    CONCAT('REV-', p_original_txn_id),
    v_amount,
    v_fee,
    p_original_txn_id
  );
  SET v_rev_txn = LAST_INSERT_ID();

  -- Parties swap on reversal: original destination returns funds to original source.
  INSERT INTO transfer_details (
    transaction_id,
    source_account_id,
    destination_account_id,
    note
  )
  VALUES (v_rev_txn, v_dst_acct, v_src_acct, v_clean_reason);

  INSERT INTO ledger_journals (transaction_id, description)
  VALUES (v_rev_txn, CONCAT('REVERSAL of ', v_ref, ': ', LEFT(v_clean_reason, 180)));
  SET v_journal = LAST_INSERT_ID();

  -- Invert every entry from the original posted journal so debits equal credits by construction.
  INSERT INTO ledger_entries (journal_id, ledger_account_id, side, amount)
  SELECT v_journal,
         ledger_account_id,
         CASE side WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END,
         amount
    FROM ledger_entries
   WHERE journal_id = v_orig_journal;

  UPDATE ledger_journals
     SET status = 'POSTED',
         posted_at = NOW()
   WHERE journal_id = v_journal;

  UPDATE transactions
     SET status = 'COMPLETED',
         completed_at = NOW()
   WHERE transaction_id = v_rev_txn;

  UPDATE transactions
     SET status = 'REVERSED'
   WHERE transaction_id = p_original_txn_id;

  INSERT INTO audit_logs (
    actor_user_id,
    action,
    entity_type,
    entity_id,
    old_values,
    new_values
  )
  VALUES (
    p_admin_user_id,
    'TRANSACTION_REVERSED',
    'TRANSACTION',
    p_original_txn_id,
    JSON_OBJECT('status', 'COMPLETED'),
    JSON_OBJECT(
      'status', 'REVERSED',
      'reversalTransactionId', v_rev_txn,
      'reason', v_clean_reason
    )
  );

  COMMIT;
  SET p_reversal_txn_id = v_rev_txn, p_result = 'COMPLETED', p_message = 'OK';
END$$

DELIMITER ;
