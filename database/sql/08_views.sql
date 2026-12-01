-- =====================================================================
-- SentinelPay | 08 Views
--
-- Balances are always derived, never stored:
--  - v_ledger_balances   balance of every ledger account (posted journals only)
--  - v_wallet_balances   balance of every wallet
--  - v_wallet_statement  wallet entries with a running balance (window function)
--
-- Depends on: 04_ledger.sql
-- Run order:  see database/README.md
-- =====================================================================

USE sentinelpay;

CREATE VIEW v_ledger_balances AS
SELECT la.ledger_account_id, la.account_kind, la.name,
       COALESCE(SUM(CASE p.side WHEN 'CREDIT' THEN p.amount ELSE -p.amount END), 0) AS balance
FROM ledger_accounts la
LEFT JOIN (SELECT e.ledger_account_id, e.side, e.amount
             FROM ledger_entries e
             JOIN ledger_journals j ON j.journal_id = e.journal_id AND j.status = 'POSTED') p
       ON p.ledger_account_id = la.ledger_account_id
GROUP BY la.ledger_account_id, la.account_kind, la.name;

CREATE VIEW v_wallet_balances AS
SELECT w.wallet_id, w.wallet_no, w.holder_id, w.status, b.balance
FROM wallets w
JOIN ledger_accounts la ON la.wallet_id = w.wallet_id
JOIN v_ledger_balances b ON b.ledger_account_id = la.ledger_account_id;

-- Statement with a running balance (window function)
CREATE VIEW v_wallet_statement AS
SELECT w.wallet_no, e.entry_id, j.posted_at, t.reference_no, tt.code AS txn_type,
       e.side, e.amount,
       SUM(CASE e.side WHEN 'CREDIT' THEN e.amount ELSE -e.amount END)
         OVER (PARTITION BY e.ledger_account_id ORDER BY e.entry_id) AS running_balance
FROM ledger_entries e
JOIN ledger_accounts la ON la.ledger_account_id = e.ledger_account_id
JOIN wallets w          ON w.wallet_id = la.wallet_id
JOIN ledger_journals j  ON j.journal_id = e.journal_id AND j.status = 'POSTED'
JOIN transactions t     ON t.transaction_id = j.transaction_id
JOIN transaction_types tt ON tt.type_id = t.type_id;
