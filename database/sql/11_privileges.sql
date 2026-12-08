-- =====================================================================
-- SentinelPay | 11 Privileges
--
-- The application user can read the ledger tables but can only change them by
-- calling sp_post_transfer or sp_reverse_transaction (which run with definer rights).
-- The backend must connect as sentinel_app, not as root.
-- Replace the password before using this anywhere real.
--
-- Depends on: 01 to 09 (tables, views and the procedure must exist)
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE USER IF NOT EXISTS 'sentinel_app'@'localhost' IDENTIFIED BY 'sentinel123';

GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.roles             TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.user_roles        TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.beneficiaries     TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.wallet_types         TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.global_wallet_limits TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.wallet_limits        TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.wallet_self_limits   TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.transaction_types TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.fee_rules         TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.risk_rules        TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE, DELETE ON sentinelpay.risk_rule_params  TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.app_users       TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.account_holders TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.agent_profiles  TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.wallets         TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.fraud_cases     TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.risk_alerts     TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT ON sentinelpay.case_events TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT ON sentinelpay.audit_logs  TO 'sentinel_app'@'localhost';
GRANT SELECT, INSERT, UPDATE ON sentinelpay.support_requests TO 'sentinel_app'@'localhost';

-- Read-only: money tables change only through the procedure
GRANT SELECT ON sentinelpay.ledger_accounts             TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.ledger_journals             TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.ledger_entries              TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.transactions                TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.transfer_details            TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.transaction_status_history  TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.v_ledger_balances           TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.v_wallet_balances           TO 'sentinel_app'@'localhost';
GRANT SELECT ON sentinelpay.v_wallet_statement          TO 'sentinel_app'@'localhost';
GRANT EXECUTE ON PROCEDURE sentinelpay.sp_post_transfer       TO 'sentinel_app'@'localhost';
GRANT EXECUTE ON PROCEDURE sentinelpay.sp_reverse_transaction TO 'sentinel_app'@'localhost';
GRANT EXECUTE ON PROCEDURE sentinelpay.sp_run_fraud_rules     TO 'sentinel_app'@'localhost';
GRANT EXECUTE ON FUNCTION  sentinelpay.fn_quote_fee           TO 'sentinel_app'@'localhost';

