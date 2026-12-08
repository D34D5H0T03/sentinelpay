// Stage 0 check: can we reach the database as the app user, with the right
// time zone, and do the privileges behave the way 11_privileges.sql says?
// Run with:  npm run db:check      (from the backend/ folder)

import mysql from 'mysql2/promise';

const required = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'DB_TIMEZONE'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  console.error(`Missing in .env: ${missing.join(', ')}`);
  process.exit(1);
}

// These options move to src/config/db.js in Stage 1, so the whole app shares them.
const connectionOptions = {
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  timezone: process.env.DB_TIMEZONE, // how the driver converts DATETIME <-> JS Date
  supportBigNumbers: true,           // BIGINT ids are never silently rounded...
  bigNumberStrings: false,  
  allowPublicKeyRetrieval: true,         // ...and stay plain numbers while they are safe
  // DECIMAL columns come back as strings (the default): exactly what money needs.
};

let conn;
try {
  conn = await mysql.createConnection(connectionOptions);
} catch (err) {
  console.error(`Cannot connect: ${err.code} - ${err.message}`);
  process.exit(1);
}

// The driver option above only affects JavaScript. This tells the MySQL
// session itself, so NOW() and CURDATE() (used by the daily-limit check in
// sp_post_transfer) agree with Dhaka days. Every connection must do this.
await conn.query('SET time_zone = ?', [process.env.DB_TIMEZONE]);

let failed = 0;
async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`PASS  ${name}${detail ? `  ->  ${detail}` : ''}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}  ->  ${err.message}`);
  }
}

await check('connected as the app user, not root', async () => {
  const [[row]] = await conn.query('SELECT CURRENT_USER() AS who, DATABASE() AS db');
  if (!row.who.startsWith('sentinel_app@')) throw new Error(`connected as ${row.who}`);
  return `${row.who} on ${row.db}`;
});

await check('all 25 tables exist', async () => {
  const [[row]] = await conn.query(
    `SELECT COUNT(*) AS n FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'`
  );
  if (row.n !== 25) throw new Error(`expected 25 tables, found ${row.n}`);
  return `${row.n} tables`;
});

await check('session time zone matches DB_TIMEZONE', async () => {
  const match = /^([+-])(\d{2}):(\d{2})$/.exec(process.env.DB_TIMEZONE);
  if (!match) throw new Error('DB_TIMEZONE must look like +06:00');
  const expected = (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
  const [[row]] = await conn.query(
    `SELECT @@session.time_zone AS tz,
            TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS offsetMinutes,
            DATE_FORMAT(CURDATE(), '%Y-%m-%d') AS today`
  );
  if (row.offsetMinutes !== expected) {
    throw new Error(`NOW() is ${row.offsetMinutes} min from UTC, expected ${expected}`);
  }
  return `session ${row.tz}, today in this zone is ${row.today}`;
});

await check('wallet balances are derived from the ledger', async () => {
  const [rows] = await conn.query('SELECT wallet_no, balance FROM v_wallet_balances ORDER BY wallet_id');
  if (rows.length === 0) {
    throw new Error('no wallets found; load the demo data (database/reset.sh --demo)');
  }
  return rows.map((r) => `${r.wallet_no}=${r.balance}`).join(', ');
});

await check('trial balance is exactly 0.00', async () => {
  const [[row]] = await conn.query('SELECT SUM(balance) AS total FROM v_ledger_balances');
  if (row.total !== '0.00') throw new Error(`trial balance is ${row.total}`); // string compare on purpose
  return row.total;
});

await check('app user cannot write to ledger_entries directly', async () => {
  try {
    await conn.query(
      "INSERT INTO ledger_entries (journal_id, ledger_account_id, side, amount) VALUES (1, 1, 'DEBIT', 1.00)"
    );
  } catch (err) {
    if (err.code === 'ER_TABLEACCESS_DENIED_ERROR') return 'access denied, as intended';
    throw new Error(`expected access denied, got ${err.code}: ${err.message}`);
  }
  throw new Error('the insert succeeded: check 11_privileges.sql');
});

await conn.end();
console.log(failed === 0 ? '\nAll checks passed. Stage 0 is done.' : `\n${failed} check(s) failed.`);
process.exitCode = failed === 0 ? 0 : 1;
