#!/usr/bin/env bash
# Rebuilds the SentinelPay database from the numbered files in sql/.
# Usage:  ./reset.sh          structure + reference data
#         ./reset.sh --demo   also loads the demo data
# Uses the mysql command-line client on purpose: the files use DELIMITER,
# which database drivers such as mysql2 do not understand.
set -euo pipefail
cd "$(dirname "$0")"
cat sql/*.sql | mysql -u root -p
if [[ "${1:-}" == "--demo" ]]; then
  mysql -u root -p sentinelpay < demo/90_demo_data.sql
fi
echo "SentinelPay database ready."
