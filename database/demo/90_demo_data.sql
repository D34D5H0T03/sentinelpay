-- =====================================================================
-- SentinelPay | 90 Demo data and checks (optional)
--
-- Sample users, wallets and limits, then a float load, a cash-in, a transfer, a
-- deliberate failure and a repeated request, followed by balance and trial-balance
-- checks. Password hashes are placeholders: replace them with real bcrypt hashes
-- (the backend seed script does this).
--
-- Depends on: all of sql/ (run after 11_privileges.sql)
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

INSERT INTO app_users (phone, email, password_hash) VALUES
  ('01700000000', 'admin@sentinelpay.test',   '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP'),
  ('01700000001', 'analyst@sentinelpay.test', '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP'),
  ('01711111111', NULL, '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP'),
  ('01722222222', NULL, '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP'),
  ('01733333333', NULL, '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP'),
  ('01788888888', 'auditor@sentinelpay.test', '$2b$10$PLACEHOLDER_HASH_REPLACE_IN_APP');

INSERT INTO user_roles (user_id, role_id)
SELECT u.user_id, r.role_id FROM app_users u JOIN roles r
  ON (u.phone = '01700000000' AND r.role_name = 'ADMIN')
  OR (u.phone = '01700000001' AND r.role_name = 'FRAUD_ANALYST')
  OR (u.phone IN ('01711111111','01722222222') AND r.role_name = 'CUSTOMER')
  OR (u.phone = '01733333333' AND r.role_name = 'AGENT')
  OR (u.phone = '01788888888' AND r.role_name = 'AUDITOR');

INSERT INTO account_holders (user_id, holder_type, full_name, date_of_birth, address, kyc_status)
SELECT user_id, 'CUSTOMER', 'Demo Customer One', '1999-04-12', 'Dhaka', 'VERIFIED' FROM app_users WHERE phone = '01711111111';
INSERT INTO account_holders (user_id, holder_type, full_name, date_of_birth, address, kyc_status)
SELECT user_id, 'CUSTOMER', 'Demo Customer Two', '2000-09-30', 'Chattogram', 'VERIFIED' FROM app_users WHERE phone = '01722222222';
INSERT INTO account_holders (user_id, holder_type, full_name, date_of_birth, address, kyc_status)
SELECT user_id, 'AGENT', 'Demo Agent', '1988-01-20', 'Dhaka', 'VERIFIED' FROM app_users WHERE phone = '01733333333';

INSERT INTO agent_profiles (holder_id, agent_code, outlet_name, district, commission_rate)
SELECT h.holder_id, 'AG-DHK-001', 'Demo Telecom and Cash Point', 'Dhaka', 0.0040
  FROM account_holders h JOIN app_users u ON u.user_id = h.user_id WHERE u.phone = '01733333333';

-- Wallets (each automatically gets its ledger account via trigger)
INSERT INTO wallets (holder_id, wallet_type_id, wallet_no)
SELECT h.holder_id, wt.wallet_type_id, u.phone
  FROM account_holders h JOIN app_users u ON u.user_id = h.user_id
  JOIN wallet_types wt ON wt.code = 'PERSONAL'
 WHERE u.phone IN ('01711111111', '01722222222');
INSERT INTO wallets (holder_id, wallet_type_id, wallet_no, label)
SELECT h.holder_id, wt.wallet_type_id, 'AG-DHK-001', 'Float'
  FROM account_holders h JOIN app_users u ON u.user_id = h.user_id
  JOIN wallet_types wt ON wt.code = 'AGENT_FLOAT'
 WHERE u.phone = '01733333333';

-- Limits for the customer wallets
INSERT INTO wallet_limits (wallet_id, limit_type, effective_from, max_amount)
SELECT w.wallet_id, l.limit_type, '2026-01-01', l.max_amount
  FROM wallets w
  JOIN (SELECT 'PER_TXN' AS limit_type, 25000.00 AS max_amount
        UNION ALL SELECT 'DAILY', 50000.00
        UNION ALL SELECT 'MONTHLY', 200000.00) l
 WHERE w.wallet_no IN ('01711111111', '01722222222');

-- Money flow: settlement -> agent float -> customer 1 -> customer 2
SET @admin = (SELECT user_id FROM app_users WHERE phone = '01700000000');
SET @agent = (SELECT user_id FROM app_users WHERE phone = '01733333333');
SET @cust1 = (SELECT user_id FROM app_users WHERE phone = '01711111111');
SET @cust2 = (SELECT user_id FROM app_users WHERE phone = '01722222222');

CALL sp_post_transfer('FLOAT_LOAD', @admin, 'demo-001', 'SETTLEMENT', 'AG-DHK-001', 100000.00, 'Initial float', @tx, @res, @msg);
SELECT @tx AS txn_id, @res AS result, @msg AS message;
CALL sp_post_transfer('CASH_IN',    @agent, 'demo-002', 'AG-DHK-001', '01711111111', 5000.00, 'Cash in at outlet', @tx, @res, @msg);
SELECT @tx AS txn_id, @res AS result, @msg AS message;
CALL sp_post_transfer('SEND_MONEY', @cust1, 'demo-003', '01711111111', '01722222222', 1200.00, 'Rent share', @tx, @res, @msg);
SELECT @tx AS txn_id, @res AS result, @msg AS message;
-- Deliberate failure: customer 2 only has 1200, so this is recorded as FAILED
CALL sp_post_transfer('SEND_MONEY', @cust2, 'demo-004', '01722222222', '01711111111', 9999.00, 'Too much', @tx, @res, @msg);
SELECT @tx AS txn_id, @res AS result, @msg AS message;
-- Repeating a request returns the original result and moves no money
CALL sp_post_transfer('SEND_MONEY', @cust1, 'demo-003', '01711111111', '01722222222', 1200.00, 'Rent share', @tx, @res, @msg);
SELECT @tx AS txn_id, @res AS result, @msg AS message;

-- Expected: agent 95000.00, customer 1 3795.00 (5000 - 1200 - 5 fee),
-- customer 2 1200.00, FEE_REVENUE 5.00, SETTLEMENT -100000.00
SELECT * FROM v_wallet_balances;
SELECT * FROM v_ledger_balances;
SELECT * FROM v_wallet_statement WHERE wallet_no = '01711111111';
SELECT transaction_id, reference_no, status, failure_reason FROM transactions;

-- Trial balance: must be exactly 0.00 (money is never created or destroyed)
SELECT SUM(balance) AS trial_balance FROM v_ledger_balances;

-- These must FAIL (uncomment one at a time to see the protections work):
-- UPDATE ledger_entries SET amount = 1 WHERE entry_id = 1;
-- DELETE FROM ledger_entries WHERE entry_id = 1;
-- UPDATE transactions SET amount = 1 WHERE transaction_id = 1;
