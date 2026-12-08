-- =====================================================================
-- SentinelPay | 09 Posting procedure: the only way money moves
--
-- sp_post_transfer validates, calculates the fee, records the attempt, locks both
-- ledger accounts in a fixed order, checks funds and limits, writes a balanced
-- journal, posts it and completes the transaction, all atomically.
-- p_source_ref / p_dest_ref accept a wallet_no or a system code (e.g. SETTLEMENT).
-- Business failures are recorded as FAILED transactions and returned in
-- p_result / p_message instead of raising an error.
--
-- Depends on: 01 to 08
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

DROP PROCEDURE IF EXISTS sp_post_transfer;

DELIMITER $$

CREATE PROCEDURE sp_post_transfer(
  IN  p_type_code   VARCHAR(30),
  IN  p_user_id     INT UNSIGNED,
  IN  p_idem_key    VARCHAR(64),
  IN  p_source_ref  VARCHAR(30),
  IN  p_dest_ref    VARCHAR(30),
  IN  p_amount      DECIMAL(15,2),
  IN  p_note        VARCHAR(255),
  OUT p_txn_id      BIGINT UNSIGNED,
  OUT p_result      VARCHAR(20),
  OUT p_message     VARCHAR(255)
)
proc: BEGIN
  DECLARE v_txn         BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_status      VARCHAR(20)     DEFAULT NULL;
  DECLARE v_type_id     INT UNSIGNED    DEFAULT NULL;
  DECLARE v_src_acct    INT UNSIGNED    DEFAULT NULL;
  DECLARE v_src_wallet  INT UNSIGNED    DEFAULT NULL;
  DECLARE v_src_holder  INT UNSIGNED    DEFAULT NULL;
  DECLARE v_src_wtype   VARCHAR(30)     DEFAULT NULL;
  DECLARE v_src_kyc     VARCHAR(20)     DEFAULT NULL;
  DECLARE v_src_neg     TINYINT         DEFAULT NULL;
  DECLARE v_src_wstatus VARCHAR(10)     DEFAULT NULL;
  DECLARE v_dst_acct    INT UNSIGNED    DEFAULT NULL;
  DECLARE v_dst_wallet  INT UNSIGNED    DEFAULT NULL;
  DECLARE v_dst_holder  INT UNSIGNED    DEFAULT NULL;
  DECLARE v_dst_wstatus VARCHAR(10)     DEFAULT NULL;
  DECLARE v_fee_acct    INT UNSIGNED    DEFAULT NULL;
  DECLARE v_fee         DECIMAL(15,2)   DEFAULT 0.00;
  DECLARE v_total       DECIMAL(15,2)   DEFAULT 0.00;
  DECLARE v_balance     DECIMAL(15,2)   DEFAULT 0.00;
  DECLARE v_global_lim  DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_admin_lim   DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_self_lim    DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_ceiling     DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_limit       DECIMAL(15,2)   DEFAULT NULL;
  DECLARE v_used        DECIMAL(15,2)   DEFAULT 0.00;
  DECLARE v_locked      INT             DEFAULT 0;
  DECLARE v_journal     BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_msg         VARCHAR(255)    DEFAULT NULL;

  -- Any error: undo the money movement, then mark the attempt FAILED
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    GET DIAGNOSTICS CONDITION 1 v_msg = MESSAGE_TEXT;
    ROLLBACK;
    IF v_txn IS NOT NULL THEN
      UPDATE transactions
         SET status = 'FAILED', failure_reason = LEFT(v_msg, 255)
       WHERE transaction_id = v_txn AND status = 'INITIATED';
      COMMIT;
    END IF;
    SET p_txn_id = v_txn, p_result = 'FAILED', p_message = v_msg;
  END;

  -- READ COMMITTED so the balance read below always sees the latest
  -- committed entries once the account rows are locked
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;

  -- ---- Validate input (no transaction row is created for bad input) ----
  IF p_amount IS NULL OR p_amount <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INVALID_AMOUNT';
  END IF;

  SELECT type_id INTO v_type_id FROM transaction_types WHERE code = p_type_code;
  IF v_type_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'UNKNOWN_TRANSACTION_TYPE';
  END IF;

  -- ---- Idempotency: a repeated request returns the original result ------
  SELECT transaction_id, status INTO v_txn, v_status
    FROM transactions
   WHERE initiated_by_user_id = p_user_id AND idempotency_key = p_idem_key;
  IF v_txn IS NOT NULL THEN
    SET p_txn_id = v_txn, p_result = v_status, p_message = 'DUPLICATE_REQUEST';
    LEAVE proc;
  END IF;

  -- ---- Resolve the two parties -----------------------------------------
  SELECT la.ledger_account_id, w.wallet_id, w.holder_id, wt.code, h.kyc_status, la.allow_negative, w.status
    INTO v_src_acct, v_src_wallet, v_src_holder, v_src_wtype, v_src_kyc, v_src_neg, v_src_wstatus
    FROM ledger_accounts la
    LEFT JOIN wallets w ON w.wallet_id = la.wallet_id
    LEFT JOIN wallet_types wt ON wt.wallet_type_id = w.wallet_type_id
    LEFT JOIN account_holders h ON h.holder_id = w.holder_id
   WHERE w.wallet_no = p_source_ref OR la.system_code = p_source_ref LIMIT 1;
  IF v_src_acct IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SOURCE_NOT_FOUND';
  END IF;

  SELECT la.ledger_account_id, w.wallet_id, w.holder_id, w.status
    INTO v_dst_acct, v_dst_wallet, v_dst_holder, v_dst_wstatus
    FROM ledger_accounts la LEFT JOIN wallets w ON w.wallet_id = la.wallet_id
   WHERE w.wallet_no = p_dest_ref OR la.system_code = p_dest_ref LIMIT 1;
  IF v_dst_acct IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DESTINATION_NOT_FOUND';
  END IF;
  IF v_src_acct = v_dst_acct THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SOURCE_AND_DESTINATION_ARE_THE_SAME';
  END IF;
  IF p_type_code = 'SELF_TRANSFER'
     AND (v_src_wallet IS NULL OR v_dst_wallet IS NULL OR v_src_holder IS NULL OR v_src_holder <> v_dst_holder) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SELF_TRANSFER_REQUIRES_SAME_HOLDER';
  END IF;

  -- ---- Fee (charged to the source on top of the amount) -----------------
  IF p_type_code = 'SELF_TRANSFER' THEN
    SET v_fee = 0.00;
  ELSE
    SET v_fee = fn_quote_fee(p_type_code, p_amount);
  END IF;
  SET v_total = p_amount + v_fee;
  SELECT ledger_account_id INTO v_fee_acct FROM ledger_accounts WHERE system_code = 'FEE_REVENUE';

  -- ---- Record the attempt (autocommit: it survives a later rollback) -----
  INSERT INTO transactions (reference_no, type_id, initiated_by_user_id, idempotency_key, amount, fee_amount)
  VALUES (CONCAT('TX-', UPPER(SUBSTRING(REPLACE(UUID(), '-', ''), 1, 16))),
          v_type_id, p_user_id, p_idem_key, p_amount, v_fee);
  SET v_txn = LAST_INSERT_ID();
  INSERT INTO transfer_details (transaction_id, source_account_id, destination_account_id, note)
  VALUES (v_txn, v_src_acct, v_dst_acct, p_note);

  -- ---- The atomic part ---------------------------------------------------
  START TRANSACTION;

  -- Lock both ledger accounts (always in the same scan order, to avoid deadlocks)
  SELECT COUNT(*) INTO v_locked
    FROM ledger_accounts
   WHERE ledger_account_id IN (v_src_acct, v_dst_acct) FOR UPDATE;

  -- Business rules (any failure raises an error caught by the handler)
  IF v_src_wallet IS NOT NULL AND v_src_wstatus <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SOURCE_WALLET_NOT_ACTIVE';
  END IF;
  IF v_dst_wallet IS NOT NULL AND v_dst_wstatus <> 'ACTIVE' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DESTINATION_WALLET_NOT_ACTIVE';
  END IF;

  SELECT COALESCE(SUM(CASE side WHEN 'CREDIT' THEN amount ELSE -amount END), 0)
    INTO v_balance FROM ledger_entries WHERE ledger_account_id = v_src_acct;
  IF v_src_neg = 0 AND v_balance < v_total THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'INSUFFICIENT_FUNDS';
  END IF;

  IF v_src_wallet IS NOT NULL AND p_type_code <> 'SELF_TRANSFER' THEN
    -- per-transaction limit: LEAST(ceiling, self_limit), where ceiling = COALESCE(admin_override, global_tier)
    SET v_global_lim = NULL, v_admin_lim = NULL, v_self_lim = NULL, v_ceiling = NULL, v_limit = NULL;
    IF v_src_wtype = 'PERSONAL' AND v_src_kyc IS NOT NULL THEN
      SELECT max_amount INTO v_global_lim
        FROM global_wallet_limits
       WHERE kyc_status = v_src_kyc AND limit_type = 'PER_TXN' LIMIT 1;
      SELECT max_amount INTO v_self_lim
        FROM wallet_self_limits
       WHERE wallet_id = v_src_wallet AND limit_type = 'PER_TXN' LIMIT 1;
    END IF;
    SELECT max_amount INTO v_admin_lim FROM wallet_limits
     WHERE wallet_id = v_src_wallet AND limit_type = 'PER_TXN'
       AND effective_from <= CURDATE() AND (effective_to IS NULL OR effective_to >= CURDATE())
     ORDER BY effective_from DESC LIMIT 1;
    SET v_ceiling = COALESCE(v_admin_lim, v_global_lim);
    SET v_limit = IF(v_ceiling IS NULL, v_self_lim, IF(v_self_lim IS NULL, v_ceiling, LEAST(v_ceiling, v_self_lim)));
    IF v_limit IS NOT NULL AND p_amount > v_limit THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'PER_TRANSACTION_LIMIT_EXCEEDED';
    END IF;

    -- daily limit
    SET v_global_lim = NULL, v_admin_lim = NULL, v_self_lim = NULL, v_ceiling = NULL, v_limit = NULL;
    IF v_src_wtype = 'PERSONAL' AND v_src_kyc IS NOT NULL THEN
      SELECT max_amount INTO v_global_lim
        FROM global_wallet_limits
       WHERE kyc_status = v_src_kyc AND limit_type = 'DAILY' LIMIT 1;
      SELECT max_amount INTO v_self_lim
        FROM wallet_self_limits
       WHERE wallet_id = v_src_wallet AND limit_type = 'DAILY' LIMIT 1;
    END IF;
    SELECT max_amount INTO v_admin_lim FROM wallet_limits
     WHERE wallet_id = v_src_wallet AND limit_type = 'DAILY'
       AND effective_from <= CURDATE() AND (effective_to IS NULL OR effective_to >= CURDATE())
     ORDER BY effective_from DESC LIMIT 1;
    SET v_ceiling = COALESCE(v_admin_lim, v_global_lim);
    SET v_limit = IF(v_ceiling IS NULL, v_self_lim, IF(v_self_lim IS NULL, v_ceiling, LEAST(v_ceiling, v_self_lim)));
    IF v_limit IS NOT NULL THEN
      SELECT COALESCE(SUM(t.amount), 0) INTO v_used
        FROM transactions t
        JOIN transfer_details d ON d.transaction_id = t.transaction_id
        JOIN transaction_types tt ON tt.type_id = t.type_id
       WHERE d.source_account_id = v_src_acct AND t.status = 'COMPLETED'
         AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
         AND t.completed_at >= CURDATE();
      IF v_used + p_amount > v_limit THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'DAILY_LIMIT_EXCEEDED';
      END IF;
    END IF;

    -- monthly limit
    SET v_global_lim = NULL, v_admin_lim = NULL, v_self_lim = NULL, v_ceiling = NULL, v_limit = NULL;
    IF v_src_wtype = 'PERSONAL' AND v_src_kyc IS NOT NULL THEN
      SELECT max_amount INTO v_global_lim
        FROM global_wallet_limits
       WHERE kyc_status = v_src_kyc AND limit_type = 'MONTHLY' LIMIT 1;
      SELECT max_amount INTO v_self_lim
        FROM wallet_self_limits
       WHERE wallet_id = v_src_wallet AND limit_type = 'MONTHLY' LIMIT 1;
    END IF;
    SELECT max_amount INTO v_admin_lim FROM wallet_limits
     WHERE wallet_id = v_src_wallet AND limit_type = 'MONTHLY'
       AND effective_from <= CURDATE() AND (effective_to IS NULL OR effective_to >= CURDATE())
     ORDER BY effective_from DESC LIMIT 1;
    SET v_ceiling = COALESCE(v_admin_lim, v_global_lim);
    SET v_limit = IF(v_ceiling IS NULL, v_self_lim, IF(v_self_lim IS NULL, v_ceiling, LEAST(v_ceiling, v_self_lim)));
    IF v_limit IS NOT NULL THEN
      SELECT COALESCE(SUM(t.amount), 0) INTO v_used
        FROM transactions t
        JOIN transfer_details d ON d.transaction_id = t.transaction_id
        JOIN transaction_types tt ON tt.type_id = t.type_id
       WHERE d.source_account_id = v_src_acct AND t.status = 'COMPLETED'
         AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
         AND t.completed_at >= DATE_FORMAT(CURDATE(), '%Y-%m-01');
      IF v_used + p_amount > v_limit THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'MONTHLY_LIMIT_EXCEEDED';
      END IF;
    END IF;
  END IF;

  -- Balanced journal: debit source (amount + fee), credit destination (amount),
  -- credit FEE_REVENUE (fee)
  INSERT INTO ledger_journals (transaction_id, description)
  VALUES (v_txn, CONCAT(p_type_code, ' ', COALESCE(p_note, '')));
  SET v_journal = LAST_INSERT_ID();

  INSERT INTO ledger_entries (journal_id, ledger_account_id, side, amount)
  VALUES (v_journal, v_src_acct, 'DEBIT',  v_total),
         (v_journal, v_dst_acct, 'CREDIT', p_amount);
  IF v_fee > 0 THEN
    INSERT INTO ledger_entries (journal_id, ledger_account_id, side, amount)
    VALUES (v_journal, v_fee_acct, 'CREDIT', v_fee);
  END IF;

  UPDATE ledger_journals SET status = 'POSTED', posted_at = NOW() WHERE journal_id = v_journal;  -- balance trigger runs here
  UPDATE transactions    SET status = 'COMPLETED', completed_at = NOW() WHERE transaction_id = v_txn;
  COMMIT;

  SET p_txn_id = v_txn, p_result = 'COMPLETED', p_message = 'OK';
END$$

DELIMITER ;
