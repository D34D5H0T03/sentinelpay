# SentinelPay database

26 tables, 14 triggers, 3 views, 1 function, and 3 stored procedures (`sp_post_transfer`, `sp_reverse_transaction`, `sp_run_fraud_rules`).
Requires MySQL 8.0.16 or newer (CHECK constraints are enforced from that version).

## Run it

```bash
./database/reset.sh           # drops and rebuilds everything (asks for the root password)
./database/reset.sh --demo    # same, then loads the optional demo data
```

From the repository root: `npm run db:reset`.

The files are plain SQL and run in filename order. Use the `mysql` command-line
client, not a JavaScript driver: the trigger and procedure files use `DELIMITER`.
Each file starts with `USE sentinelpay;`, so a single file can also be run alone
once the files before it have run.

## Files, in order

| File | What it creates | Concept to explain |
|---|---|---|
| `00_reset_database.sql` | Drops and recreates the database (destructive) | Clean start |
| `01_identity.sql` | roles, app_users, user_roles, account_holders, agent_profiles | Many-to-many (has_role), ISA subtype (agent_profiles) |
| `02_wallets.sql` | wallet_types, wallets, global_wallet_limits, wallet_limits, wallet_self_limits, beneficiaries | One holder, many wallets; tiered global limits, admin overrides, and customer self-limits |
| `03_transactions.sql` | transaction_types, transactions, transaction_status_history, fee_rules | Transactions record intent and outcome, including failures |
| `04_ledger.sql` | ledger_accounts, ledger_journals, ledger_entries, transfer_details | Double-entry ledger, derived balances, weak entity (transfer_details) |
| `05_fraud.sql` | risk_rules, risk_rule_params, fraud_cases, risk_alerts, case_events | Configurable rules, alert to case workflow |
| `06_audit.sql` | audit_logs | Append-only audit trail |
| `06_support.sql` | support_requests | Structured non-messaging customer requests (reversal, fraud check, KYC, limit, unfreeze) |
| `07_triggers.sql` | 14 triggers | Rules constraints cannot express: immutable ledger, balanced journals, state machine |
| `08_views.sql` | v_ledger_balances, v_wallet_balances, v_wallet_statement | Balances are derived; window function for the running balance |
| `09_procedures.sql` | sp_post_transfer | Atomic posting, locking, idempotency, limits, fees |
| `10_reference_data.sql` | Roles, types, system accounts, fee schedule, fraud rules | Data the system needs to function |
| `11_privileges.sql` | The `sentinel_app` user and its grants | Least privilege: the app can only move money through the procedure |
| `demo/90_demo_data.sql` | Sample users, wallets, transfers, checks | Optional; shows the expected balances and the trial balance of zero |

## Table dependencies (why the order matters)

```
01 identity  <-  02 wallets  <-  04 ledger
01 identity  <-  03 transactions <-  04 ledger
01, 02, 03   <-  05 fraud
01 identity  <-  06 audit
01, 02, 03, 05 <- 06 support
```

`transfer_details` lives in `04_ledger.sql` even though it describes a transaction,
because it points at ledger accounts and so must be created after them.

## Notes

- The backend must connect as `sentinel_app`, not root, so the privileges in `11_privileges.sql` apply. Change its password first.
- The demo password hashes are placeholders. The backend seed script should replace them with real bcrypt hashes.
- Daily and monthly limits use `CURDATE()`, which follows the MySQL session time zone. Set the same session time zone for every connection (see the backend plan).
