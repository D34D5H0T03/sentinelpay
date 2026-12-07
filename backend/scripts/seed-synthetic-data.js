import crypto from "node:crypto";

import { closePool, db } from "../src/config/db.js";
import { withTransaction } from "../src/db/withTransaction.js";
import { KYC_STATUSES, ROLES, TXN_TYPES } from "../src/lib/constants.js";
import { hashPassword } from "../src/lib/password.js";
import { postTransfer } from "../src/modules/ledger/ledger.service.js";

const SYNTHETIC_ACCOUNTS = [
  {
    fullName: "Synthetic Normal Alice",
    phone: "01788880001",
    dateOfBirth: "1994-03-14",
    address: "18 Banani, Dhaka",
    perTxnLimit: "25000.00",
  },
  {
    fullName: "Synthetic Baseline Bob",
    phone: "01788880002",
    dateOfBirth: "1993-07-22",
    address: "24 Nasirabad, Chattogram",
    perTxnLimit: "25000.00",
  },
  {
    fullName: "Synthetic Velocity Tariq",
    phone: "01788880003",
    dateOfBirth: "1991-11-08",
    address: "9 Zindabazar, Sylhet",
    perTxnLimit: "25000.00",
  },
  {
    fullName: "Synthetic Structuring Nadia",
    phone: "01788880004",
    dateOfBirth: "1996-02-19",
    address: "71 Dhanmondi, Dhaka",
    perTxnLimit: "10000.00",
  },
  {
    fullName: "Synthetic Rapid Karim",
    phone: "01788880005",
    dateOfBirth: "1995-09-03",
    address: "55 Rajshahi Sadar, Rajshahi",
    perTxnLimit: "25000.00",
  },
];

async function findActorIds() {
  const [[admin]] = await db.execute(
    "SELECT user_id FROM app_users WHERE phone = ?",
    ["01700000000"],
  );
  const [[agent]] = await db.execute(
    "SELECT user_id FROM app_users WHERE phone = ?",
    ["01733333333"],
  );

  if (!admin?.user_id || !agent?.user_id) {
    throw new Error(
      "Demo Admin (01700000000) and Demo Agent (01733333333) are required. Run ./database/reset.sh --demo first.",
    );
  }

  return {
    adminId: Number(admin.user_id),
    agentId: Number(agent.user_id),
  };
}

async function ensureSyntheticCustomer(account, passwordHash) {
  return withTransaction(async (conn) => {
    const [existingUsers] = await conn.execute(
      `SELECT u.user_id, w.wallet_id, w.wallet_no
         FROM app_users u
         JOIN account_holders h ON h.user_id = u.user_id
         JOIN wallets w ON w.holder_id = h.holder_id
        WHERE u.phone = ?
        ORDER BY w.wallet_id ASC
        LIMIT 1`,
      [account.phone],
    );

    if (existingUsers.length > 0) {
      return {
        created: false,
        userId: Number(existingUsers[0].user_id),
        phone: account.phone,
        walletId: Number(existingUsers[0].wallet_id),
        walletNo: existingUsers[0].wallet_no,
      };
    }

    const [[roleRow]] = await conn.execute(
      "SELECT role_id FROM roles WHERE role_name = ? LIMIT 1",
      [ROLES.CUSTOMER],
    );
    const [[typeRow]] = await conn.execute(
      "SELECT wallet_type_id FROM wallet_types WHERE code = 'PERSONAL' LIMIT 1",
      [],
    );

    const [userRes] = await conn.execute(
      `INSERT INTO app_users (phone, password_hash, status)
       VALUES (?, ?, 'ACTIVE')`,
      [account.phone, passwordHash],
    );
    const userId = Number(userRes.insertId);

    await conn.execute(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES (?, ?)`,
      [userId, Number(roleRow.role_id)],
    );

    const [holderRes] = await conn.execute(
      `INSERT INTO account_holders
         (user_id, holder_type, full_name, date_of_birth, address, kyc_status)
       VALUES (?, 'CUSTOMER', ?, ?, ?, ?)`,
      [
        userId,
        account.fullName,
        account.dateOfBirth,
        account.address,
        KYC_STATUSES.VERIFIED,
      ],
    );
    const holderId = Number(holderRes.insertId);

    const [walletRes] = await conn.execute(
      `INSERT INTO wallets (holder_id, wallet_type_id, wallet_no, label)
       VALUES (?, ?, ?, 'Main')`,
      [holderId, Number(typeRow.wallet_type_id), account.phone],
    );
    const walletId = Number(walletRes.insertId);

    await conn.execute(
      `INSERT INTO wallet_limits (wallet_id, limit_type, effective_from, max_amount)
       VALUES
         (?, 'PER_TXN', CURDATE(), ?),
         (?, 'DAILY',   CURDATE(), 50000.00),
         (?, 'MONTHLY', CURDATE(), 200000.00)`,
      [walletId, account.perTxnLimit, walletId, walletId],
    );

    return {
      created: true,
      userId,
      phone: account.phone,
      walletId,
      walletNo: account.phone,
    };
  });
}

async function runTransfer({
  type,
  userId,
  sourceRef,
  destRef,
  amount,
  note,
}) {
  const { transaction } = await postTransfer({
    type,
    userId,
    idempotencyKey: crypto.randomUUID(),
    sourceRef,
    destRef,
    amount,
    note,
  });

  if (transaction.status !== "COMPLETED") {
    throw new Error(
      `Unexpected synthetic transfer failure for ${type} (${sourceRef} -> ${destRef}): ${transaction.status}`,
    );
  }

  return transaction;
}

async function main() {
  const rawPassword = process.env.DEMO_USER_PASSWORD;
  if (!rawPassword || rawPassword.length < 8) {
    throw new Error("DEMO_USER_PASSWORD must be configured in backend/.env.");
  }

  const { adminId, agentId } = await findActorIds();
  const passwordHash = await hashPassword(rawPassword);

  const usersByPhone = new Map();
  let newlyCreatedCount = 0;

  for (const account of SYNTHETIC_ACCOUNTS) {
    const info = await ensureSyntheticCustomer(account, passwordHash);
    usersByPhone.set(account.phone, info);
    if (info.created) {
      newlyCreatedCount += 1;
    }
  }

  const alice = usersByPhone.get("01788880001");
  const bob = usersByPhone.get("01788880002");
  const tariq = usersByPhone.get("01788880003");
  const nadia = usersByPhone.get("01788880004");
  const karim = usersByPhone.get("01788880005");

  const [[existingBurst]] = await db.execute(
    `SELECT COUNT(*) AS cnt
       FROM transactions
      WHERE initiated_by_user_id = ?
        AND status IN ('COMPLETED', 'REVERSED')`,
    [tariq.userId],
  );

  if (newlyCreatedCount === 0 && Number(existingBurst.cnt) >= 6) {
    console.log("Synthetic fraud patterns already seeded; skipping duplicate transfers.");
  } else {
    // Load float onto AG-DHK-001 to cover all synthetic CASH_IN operations cleanly.
    await runTransfer({
      type: TXN_TYPES.FLOAT_LOAD,
      userId: adminId,
      sourceRef: "SETTLEMENT",
      destRef: "AG-DHK-001",
      amount: "100000.00",
      note: "Synthetic fraud dataset float load",
    });

    // Fund baseline and suspect customer wallets via CASH_IN.
    await runTransfer({
      type: TXN_TYPES.CASH_IN,
      userId: agentId,
      sourceRef: "AG-DHK-001",
      destRef: alice.phone,
      amount: "15000.00",
      note: "Synthetic funding Alice",
    });
    await runTransfer({
      type: TXN_TYPES.CASH_IN,
      userId: agentId,
      sourceRef: "AG-DHK-001",
      destRef: bob.phone,
      amount: "10000.00",
      note: "Synthetic funding Bob",
    });
    await runTransfer({
      type: TXN_TYPES.CASH_IN,
      userId: agentId,
      sourceRef: "AG-DHK-001",
      destRef: tariq.phone,
      amount: "5000.00",
      note: "Synthetic funding Tariq",
    });
    await runTransfer({
      type: TXN_TYPES.CASH_IN,
      userId: agentId,
      sourceRef: "AG-DHK-001",
      destRef: nadia.phone,
      amount: "40000.00",
      note: "Synthetic funding Nadia",
    });

    // Baseline traffic (must NOT trigger any fraud rules):
    // Bob sends 500 (5% of his 10,000 inflow) before receiving Alice's smaller transfers,
    // and Alice sends 350 total (2.3% of 15,000 and 70% of 500, both < 90%).
    await runTransfer({
      type: TXN_TYPES.SEND_MONEY,
      userId: bob.userId,
      sourceRef: bob.walletNo,
      destRef: alice.walletNo,
      amount: "500.00",
      note: "Baseline normal transfer 1",
    });
    await runTransfer({
      type: TXN_TYPES.SEND_MONEY,
      userId: alice.userId,
      sourceRef: alice.walletNo,
      destRef: bob.walletNo,
      amount: "200.00",
      note: "Baseline normal transfer 2",
    });
    await runTransfer({
      type: TXN_TYPES.SEND_MONEY,
      userId: alice.userId,
      sourceRef: alice.walletNo,
      destRef: bob.walletNo,
      amount: "150.00",
      note: "Baseline normal transfer 3",
    });

    // Pattern 1: VELOCITY (> 5 outgoing transfers within 10 minutes).
    for (let i = 1; i <= 6; i += 1) {
      await runTransfer({
        type: TXN_TYPES.SEND_MONEY,
        userId: tariq.userId,
        sourceRef: tariq.walletNo,
        destRef: bob.walletNo,
        amount: "100.00",
        note: `Synthetic velocity burst ${i}`,
      });
    }

    // Pattern 2: STRUCTURING (3 transfers >= 90% of PER_TXN=10000.00 within 24 hours).
    for (let i = 1; i <= 3; i += 1) {
      await runTransfer({
        type: TXN_TYPES.SEND_MONEY,
        userId: nadia.userId,
        sourceRef: nadia.walletNo,
        destRef: bob.walletNo,
        amount: "9500.00",
        note: `Synthetic structuring split ${i}`,
      });
    }

    // Pattern 3: RAPID_IN_OUT (10000.00 received then 9400.00 sent out immediately >= 90%).
    await runTransfer({
      type: TXN_TYPES.CASH_IN,
      userId: agentId,
      sourceRef: "AG-DHK-001",
      destRef: karim.phone,
      amount: "10000.00",
      note: "Synthetic rapid inflow Karim",
    });
    await runTransfer({
      type: TXN_TYPES.SEND_MONEY,
      userId: karim.userId,
      sourceRef: karim.walletNo,
      destRef: bob.walletNo,
      amount: "9400.00",
      note: "Synthetic rapid outflow Karim",
    });
  }

  const [balances] = await db.execute(
    `SELECT wallet_no, balance
       FROM v_wallet_balances
      WHERE wallet_no IN (?, ?, ?, ?, ?)
      ORDER BY wallet_no ASC`,
    SYNTHETIC_ACCOUNTS.map((a) => a.phone),
  );
  const [[tb]] = await db.execute(
    "SELECT SUM(balance) AS total FROM v_ledger_balances",
  );

  if (tb.total !== "0.00") {
    throw new Error(`Trial balance check failed after seeding: ${tb.total}`);
  }

  console.log("Synthetic wallet balances:");
  for (const row of balances) {
    console.log(`  ${row.wallet_no}: ${row.balance}`);
  }
  console.log(`Trial balance: ${tb.total}`);
}

try {
  await main();
} catch (error) {
  console.error("Failed to seed synthetic fraud data:", error.message);
  process.exitCode = 1;
} finally {
  await closePool();
}
