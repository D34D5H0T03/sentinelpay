-- =====================================================================
-- SentinelPay | 10 Reference data
--
-- Data the system needs to work at all: roles, wallet types, transaction types,
-- the SETTLEMENT and FEE_REVENUE system accounts, an illustrative fee schedule,
-- and the three fraud rules with their parameters.
--
-- Depends on: 01 to 06
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

INSERT INTO roles (role_name) VALUES
  ('CUSTOMER'), ('AGENT'), ('FRAUD_ANALYST'), ('ADMIN'), ('AUDITOR');

INSERT INTO wallet_types (code, name, allowed_holder_type) VALUES
  ('PERSONAL',    'Personal wallet',    'CUSTOMER'),
  ('AGENT_FLOAT', 'Agent float wallet', 'AGENT');

INSERT INTO transaction_types (code, name) VALUES
  ('SEND_MONEY',    'Send money'),
  ('SELF_TRANSFER', 'Transfer between own wallets'),
  ('CASH_IN',       'Cash in via agent'),
  ('CASH_OUT',      'Cash out via agent'),
  ('FLOAT_LOAD',    'Agent float top-up'),
  ('REVERSAL',      'Reversal');

-- System ledger accounts (may go negative: they represent the outside world)
INSERT INTO ledger_accounts (account_kind, system_code, name, allow_negative) VALUES
  ('SYSTEM', 'SETTLEMENT',  'Settlement (source of agent float)', 1),
  ('SYSTEM', 'FEE_REVENUE', 'Fee revenue', 1);

-- Global default wallet limits per customer KYC tier (REJECTED matches UNVERIFIED by default)
INSERT INTO global_wallet_limits (kyc_status, limit_type, max_amount) VALUES
  ('UNVERIFIED', 'PER_TXN',  5000.00),
  ('UNVERIFIED', 'DAILY',   10000.00),
  ('UNVERIFIED', 'MONTHLY', 30000.00),
  ('VERIFIED',   'PER_TXN', 25000.00),
  ('VERIFIED',   'DAILY',   50000.00),
  ('VERIFIED',   'MONTHLY',200000.00),
  ('REJECTED',   'PER_TXN',  5000.00),
  ('REJECTED',   'DAILY',   10000.00),
  ('REJECTED',   'MONTHLY', 30000.00);

-- Illustrative fee schedule (change to taste)
INSERT INTO fee_rules (type_id, min_amount, max_amount, fee_flat, fee_percent, effective_from)
SELECT type_id, 1.00, 25000.00, 5.00, 0.00000, '2026-01-01' FROM transaction_types WHERE code = 'SEND_MONEY';
INSERT INTO fee_rules (type_id, min_amount, max_amount, fee_flat, fee_percent, effective_from)
SELECT type_id, 1.00, 50000.00, 0.00, 0.01850, '2026-01-01' FROM transaction_types WHERE code = 'CASH_OUT';

-- Fraud rules and their tunable parameters
INSERT INTO risk_rules (rule_code, description, severity) VALUES
  ('VELOCITY',     'Too many outgoing transfers in a short window',              'MEDIUM'),
  ('STRUCTURING',  'Repeated amounts just under the wallet limit',               'HIGH'),
  ('RAPID_IN_OUT', 'Funds received and almost fully sent on within minutes',     'HIGH');

INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'window_minutes', '10' FROM risk_rules WHERE rule_code = 'VELOCITY';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'max_transfers', '5' FROM risk_rules WHERE rule_code = 'VELOCITY';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'window_hours', '24' FROM risk_rules WHERE rule_code = 'STRUCTURING';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'min_count', '3' FROM risk_rules WHERE rule_code = 'STRUCTURING';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'limit_fraction', '0.90' FROM risk_rules WHERE rule_code = 'STRUCTURING';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'window_minutes', '30' FROM risk_rules WHERE rule_code = 'RAPID_IN_OUT';
INSERT INTO risk_rule_params (rule_id, param_name, param_value)
SELECT rule_id, 'outflow_fraction', '0.90' FROM risk_rules WHERE rule_code = 'RAPID_IN_OUT';
