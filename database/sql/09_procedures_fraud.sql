-- =====================================================================
-- SentinelPay | 09 Fraud rule evaluation procedure
--
-- sp_run_fraud_rules evaluates the three active fraud detection rules
-- (VELOCITY, STRUCTURING, RAPID_IN_OUT) over PERSONAL wallets using
-- thresholds configured in risk_rules and risk_rule_params.
-- Administrative REVERSAL transactions are excluded; REVERSED original
-- transfers remain visible to behavioral checks.
-- Alerts deduplicate via uq_alert_dedupe (rule_id, wallet_id, window_start).
--
-- Depends on: 01 to 09_procedures.sql, 10_reference_data.sql
-- Run order:  sorts between 09_procedures.sql and 09_reversal_procedure.sql
-- =====================================================================

USE sentinelpay;

DROP PROCEDURE IF EXISTS sp_run_fraud_rules;

DELIMITER $$

CREATE PROCEDURE sp_run_fraud_rules(
  IN  p_as_of          DATETIME,
  OUT p_alerts_created INT
)
proc: BEGIN
  DECLARE v_as_of            DATETIME      DEFAULT NULL;
  DECLARE v_vel_rule_id      INT UNSIGNED  DEFAULT NULL;
  DECLARE v_vel_active       TINYINT(1)    DEFAULT 0;
  DECLARE v_vel_win_min      INT           DEFAULT 10;
  DECLARE v_vel_max_txns     INT           DEFAULT 5;

  DECLARE v_str_rule_id      INT UNSIGNED  DEFAULT NULL;
  DECLARE v_str_active       TINYINT(1)    DEFAULT 0;
  DECLARE v_str_win_hrs      INT           DEFAULT 24;
  DECLARE v_str_min_cnt      INT           DEFAULT 3;
  DECLARE v_str_limit_frac   DECIMAL(10,4) DEFAULT 0.9000;

  DECLARE v_rap_rule_id      INT UNSIGNED  DEFAULT NULL;
  DECLARE v_rap_active       TINYINT(1)    DEFAULT 0;
  DECLARE v_rap_win_min      INT           DEFAULT 30;
  DECLARE v_rap_out_frac     DECIMAL(10,4) DEFAULT 0.9000;

  DECLARE v_total_inserted   INT           DEFAULT 0;

  SET v_as_of = COALESCE(p_as_of, NOW());

  -- ---- Load rule definitions and current tunable parameters --------------
  SELECT rule_id, is_active
    INTO v_vel_rule_id, v_vel_active
    FROM risk_rules
   WHERE rule_code = 'VELOCITY'
   LIMIT 1;

  IF v_vel_rule_id IS NOT NULL AND v_vel_active = 1 THEN
    SELECT COALESCE(MAX(CASE WHEN param_name = 'window_minutes' THEN CAST(param_value AS UNSIGNED) END), 10),
           COALESCE(MAX(CASE WHEN param_name = 'max_transfers'  THEN CAST(param_value AS UNSIGNED) END), 5)
      INTO v_vel_win_min, v_vel_max_txns
      FROM risk_rule_params
     WHERE rule_id = v_vel_rule_id;

    INSERT IGNORE INTO risk_alerts (
      rule_id,
      wallet_id,
      triggering_transaction_id,
      window_start,
      window_end,
      details
    )
    WITH outgoing AS (
      SELECT w.wallet_id,
             t.transaction_id,
             t.completed_at
        FROM transactions t
        JOIN transaction_types tt ON tt.type_id = t.type_id
        JOIN transfer_details td  ON td.transaction_id = t.transaction_id
        JOIN ledger_accounts la   ON la.ledger_account_id = td.source_account_id
        JOIN wallets w            ON w.wallet_id = la.wallet_id
        JOIN wallet_types wt      ON wt.wallet_type_id = w.wallet_type_id
       WHERE wt.code = 'PERSONAL'
         AND t.status IN ('COMPLETED', 'REVERSED')
         AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
         AND t.completed_at IS NOT NULL
         AND t.completed_at <= v_as_of
         AND t.completed_at >= DATE_SUB(v_as_of, INTERVAL 30 DAY)
    ),
    burst_windows AS (
      SELECT o1.wallet_id,
             o1.transaction_id AS trigger_txn_id,
             o1.completed_at   AS window_end,
             MIN(o2.completed_at) AS window_start,
             COUNT(*) AS txn_count
        FROM outgoing o1
        JOIN outgoing o2
          ON o2.wallet_id = o1.wallet_id
         AND o2.completed_at >= DATE_SUB(o1.completed_at, INTERVAL v_vel_win_min MINUTE)
         AND (
              o2.completed_at < o1.completed_at
           OR (o2.completed_at = o1.completed_at AND o2.transaction_id <= o1.transaction_id)
         )
       GROUP BY o1.wallet_id, o1.transaction_id, o1.completed_at
      HAVING COUNT(*) > v_vel_max_txns
    ),
    ranked_bursts AS (
      SELECT wallet_id,
             trigger_txn_id,
             window_start,
             window_end,
             txn_count,
             ROW_NUMBER() OVER (
               PARTITION BY wallet_id, window_start
               ORDER BY window_end DESC, trigger_txn_id DESC
             ) AS rn
        FROM burst_windows
    )
    SELECT v_vel_rule_id,
           wallet_id,
           trigger_txn_id,
           window_start,
           window_end,
           CONCAT(txn_count, ' outgoing transfers within ', v_vel_win_min,
                  ' min (threshold > ', v_vel_max_txns, ')')
      FROM ranked_bursts
     WHERE rn = 1;

    SET v_total_inserted = v_total_inserted + ROW_COUNT();
  END IF;

  -- ---- Rule 2: STRUCTURING -----------------------------------------------
  SELECT rule_id, is_active
    INTO v_str_rule_id, v_str_active
    FROM risk_rules
   WHERE rule_code = 'STRUCTURING'
   LIMIT 1;

  IF v_str_rule_id IS NOT NULL AND v_str_active = 1 THEN
    SELECT COALESCE(MAX(CASE WHEN param_name = 'window_hours'   THEN CAST(param_value AS UNSIGNED) END), 24),
           COALESCE(MAX(CASE WHEN param_name = 'min_count'      THEN CAST(param_value AS UNSIGNED) END), 3),
           COALESCE(MAX(CASE WHEN param_name = 'limit_fraction' THEN CAST(param_value AS DECIMAL(10,4)) END), 0.9000)
      INTO v_str_win_hrs, v_str_min_cnt, v_str_limit_frac
      FROM risk_rule_params
     WHERE rule_id = v_str_rule_id;

    INSERT IGNORE INTO risk_alerts (
      rule_id,
      wallet_id,
      triggering_transaction_id,
      window_start,
      window_end,
      details
    )
    WITH tx_with_limit AS (
      SELECT w.wallet_id,
             t.transaction_id,
             t.amount,
             t.completed_at,
             LEAST(
               COALESCE(wl.max_amount, gwl.max_amount),
               COALESCE(wsl.max_amount, COALESCE(wl.max_amount, gwl.max_amount))
             ) AS per_txn_limit,
             ROW_NUMBER() OVER (
               PARTITION BY w.wallet_id, t.transaction_id
               ORDER BY wl.effective_from DESC
             ) AS limit_rn
        FROM transactions t
        JOIN transaction_types tt ON tt.type_id = t.type_id
        JOIN transfer_details td  ON td.transaction_id = t.transaction_id
        JOIN ledger_accounts la   ON la.ledger_account_id = td.source_account_id
        JOIN wallets w            ON w.wallet_id = la.wallet_id
        JOIN wallet_types wt      ON wt.wallet_type_id = w.wallet_type_id
        JOIN account_holders h    ON h.holder_id = w.holder_id
        LEFT JOIN global_wallet_limits gwl
          ON gwl.kyc_status = h.kyc_status
         AND gwl.limit_type = 'PER_TXN'
        LEFT JOIN wallet_limits wl
          ON wl.wallet_id = w.wallet_id
         AND wl.limit_type = 'PER_TXN'
         AND wl.effective_from <= DATE(t.completed_at)
         AND (wl.effective_to IS NULL OR wl.effective_to >= DATE(t.completed_at))
        LEFT JOIN wallet_self_limits wsl
          ON wsl.wallet_id = w.wallet_id
         AND wsl.limit_type = 'PER_TXN'
       WHERE wt.code = 'PERSONAL'
         AND COALESCE(wl.max_amount, gwl.max_amount) IS NOT NULL
         AND t.status IN ('COMPLETED', 'REVERSED')
         AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
         AND t.completed_at IS NOT NULL
         AND t.completed_at <= v_as_of
         AND t.completed_at >= DATE_SUB(v_as_of, INTERVAL 30 DAY)
    ),
    near_limit AS (
      SELECT wallet_id,
             transaction_id,
             amount,
             completed_at,
             per_txn_limit
        FROM tx_with_limit
       WHERE limit_rn = 1
         AND amount >= ROUND(per_txn_limit * v_str_limit_frac, 2)
         AND amount <= per_txn_limit
    ),
    struct_windows AS (
      SELECT n1.wallet_id,
             n1.transaction_id AS trigger_txn_id,
             n1.completed_at   AS window_end,
             MIN(n2.completed_at) AS window_start,
             COUNT(*) AS hit_count,
             MAX(n1.per_txn_limit) AS per_txn_limit
        FROM near_limit n1
        JOIN near_limit n2
          ON n2.wallet_id = n1.wallet_id
         AND n2.completed_at >= DATE_SUB(n1.completed_at, INTERVAL v_str_win_hrs HOUR)
         AND (
              n2.completed_at < n1.completed_at
           OR (n2.completed_at = n1.completed_at AND n2.transaction_id <= n1.transaction_id)
         )
       GROUP BY n1.wallet_id, n1.transaction_id, n1.completed_at
      HAVING COUNT(*) >= v_str_min_cnt
    ),
    ranked_struct AS (
      SELECT wallet_id,
             trigger_txn_id,
             window_start,
             window_end,
             hit_count,
             per_txn_limit,
             ROW_NUMBER() OVER (
               PARTITION BY wallet_id, window_start
               ORDER BY window_end DESC, trigger_txn_id DESC
             ) AS rn
        FROM struct_windows
    )
    SELECT v_str_rule_id,
           wallet_id,
           trigger_txn_id,
           window_start,
           window_end,
           CONCAT(hit_count, ' transfers >= ',
                  ROUND(per_txn_limit * v_str_limit_frac, 2),
                  ' (', ROUND(v_str_limit_frac * 100, 0), '% of limit ', per_txn_limit,
                  ') within ', v_str_win_hrs, 'h')
      FROM ranked_struct
     WHERE rn = 1;

    SET v_total_inserted = v_total_inserted + ROW_COUNT();
  END IF;

  -- ---- Rule 3: RAPID_IN_OUT ----------------------------------------------
  SELECT rule_id, is_active
    INTO v_rap_rule_id, v_rap_active
    FROM risk_rules
   WHERE rule_code = 'RAPID_IN_OUT'
   LIMIT 1;

  IF v_rap_rule_id IS NOT NULL AND v_rap_active = 1 THEN
    SELECT COALESCE(MAX(CASE WHEN param_name = 'window_minutes'   THEN CAST(param_value AS UNSIGNED) END), 30),
           COALESCE(MAX(CASE WHEN param_name = 'outflow_fraction' THEN CAST(param_value AS DECIMAL(10,4)) END), 0.9000)
      INTO v_rap_win_min, v_rap_out_frac
      FROM risk_rule_params
     WHERE rule_id = v_rap_rule_id;

    INSERT IGNORE INTO risk_alerts (
      rule_id,
      wallet_id,
      triggering_transaction_id,
      window_start,
      window_end,
      details
    )
    WITH wallet_txns AS (
      SELECT w.wallet_id,
             la.ledger_account_id,
             t.transaction_id,
             t.amount,
             t.completed_at,
             td.source_account_id,
             td.destination_account_id
        FROM transactions t
        JOIN transaction_types tt ON tt.type_id = t.type_id
        JOIN transfer_details td  ON td.transaction_id = t.transaction_id
        JOIN ledger_accounts la
          ON la.ledger_account_id IN (td.source_account_id, td.destination_account_id)
        JOIN wallets w            ON w.wallet_id = la.wallet_id
        JOIN wallet_types wt      ON wt.wallet_type_id = w.wallet_type_id
       WHERE wt.code = 'PERSONAL'
         AND t.status IN ('COMPLETED', 'REVERSED')
         AND tt.code NOT IN ('REVERSAL', 'SELF_TRANSFER')
         AND t.completed_at IS NOT NULL
         AND t.completed_at <= v_as_of
         AND t.completed_at >= DATE_SUB(v_as_of, INTERVAL 30 DAY)
    ),
    inflow_matches AS (
      SELECT tin.wallet_id,
             tin.transaction_id AS inflow_txn_id,
             tin.completed_at   AS window_start,
             MAX(tout.completed_at)   AS window_end,
             MAX(tout.transaction_id) AS trigger_txn_id,
             tin.amount         AS inflow_amount,
             SUM(tout.amount)   AS outflow_amount
        FROM wallet_txns tin
        JOIN wallet_txns tout
          ON tout.wallet_id = tin.wallet_id
         AND tout.source_account_id = tin.ledger_account_id
         AND tout.completed_at >= tin.completed_at
         AND tout.completed_at <= DATE_ADD(tin.completed_at, INTERVAL v_rap_win_min MINUTE)
         AND (
              tout.completed_at > tin.completed_at
           OR tout.transaction_id > tin.transaction_id
         )
       WHERE tin.destination_account_id = tin.ledger_account_id
       GROUP BY tin.wallet_id, tin.transaction_id, tin.completed_at, tin.amount
      HAVING SUM(tout.amount) >= ROUND(tin.amount * v_rap_out_frac, 2)
    ),
    ranked_rapid AS (
      SELECT wallet_id,
             window_start,
             window_end,
             trigger_txn_id,
             inflow_amount,
             outflow_amount,
             ROW_NUMBER() OVER (
               PARTITION BY wallet_id, window_start
               ORDER BY outflow_amount DESC, trigger_txn_id DESC
             ) AS rn
        FROM inflow_matches
    )
    SELECT v_rap_rule_id,
           wallet_id,
           trigger_txn_id,
           window_start,
           window_end,
           CONCAT('Outflow ', outflow_amount, ' of inflow ', inflow_amount,
                  ' within ', v_rap_win_min, ' min (threshold ',
                  ROUND(v_rap_out_frac * 100, 0), '%)')
      FROM ranked_rapid
     WHERE rn = 1;

    SET v_total_inserted = v_total_inserted + ROW_COUNT();
  END IF;

  SET p_alerts_created = v_total_inserted;
END$$

DELIMITER ;
