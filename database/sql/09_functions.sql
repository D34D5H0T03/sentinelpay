-- =====================================================================
-- SentinelPay | 09 Functions
--
-- Pure scalar calculations shared across procedures and application queries:
--  - fn_quote_fee  single source of truth for transaction fee calculation
--
-- Depends on: 03_transactions.sql
-- Run order:  before 09_procedures.sql (see database/README.md)
-- =====================================================================

USE sentinelpay;

DROP FUNCTION IF EXISTS fn_quote_fee;

DELIMITER $$

CREATE FUNCTION fn_quote_fee(
  p_type_code VARCHAR(30),
  p_amount    DECIMAL(15,2)
)
RETURNS DECIMAL(15,2)
NOT DETERMINISTIC
READS SQL DATA
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 OR p_type_code IN ('SELF_TRANSFER', 'REVERSAL') THEN
    RETURN 0.00;
  END IF;

  RETURN COALESCE(
    (
      SELECT fr.fee_flat + ROUND(p_amount * fr.fee_percent, 2)
        FROM fee_rules fr
        JOIN transaction_types tt
          ON tt.type_id = fr.type_id
       WHERE tt.code = p_type_code
         AND p_amount BETWEEN fr.min_amount AND fr.max_amount
         AND fr.effective_from <= CURDATE()
         AND (fr.effective_to IS NULL OR fr.effective_to >= CURDATE())
       ORDER BY fr.effective_from DESC
       LIMIT 1
    ),
    0.00
  );
END$$

DELIMITER ;
