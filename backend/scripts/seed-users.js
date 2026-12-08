import { db, closePool } from "../src/config/db.js";
import { hashPassword } from "../src/lib/password.js";

const DEMO_PHONES = [
  "01700000000", // ADMIN
  "01700000001", // FRAUD_ANALYST
  "01711111111", // CUSTOMER
  "01722222222", // CUSTOMER
  "01733333333", // AGENT
  "01788888888", // AUDITOR
];

async function seedUsers() {
  const password = process.env.DEMO_USER_PASSWORD;

  if (
    typeof password !== "string" ||
    Buffer.byteLength(password, "utf8") < 8 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new Error("DEMO_USER_PASSWORD must be between 8 and 72 UTF-8 bytes.");
  }

  const placeholders = DEMO_PHONES.map(() => "?").join(", ");

  // Make sure all expected demo accounts exist.
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total
     FROM app_users
     WHERE phone IN (${placeholders})`,
    DEMO_PHONES,
  );

  if (Number(rows[0].total) !== DEMO_PHONES.length) {
    throw new Error(
      `Expected all ${DEMO_PHONES.length} demo users. Load the demo database first.`,
    );
  }

  // Hash the demonstration password once.
  const passwordHash = await hashPassword(password);

  const [result] = await db.execute(
    `UPDATE app_users
     SET password_hash = ?
     WHERE phone IN (${placeholders})`,
    [passwordHash, ...DEMO_PHONES],
  );

  if (result.affectedRows !== DEMO_PHONES.length) {
    throw new Error("Not all demo passwords were updated.");
  }

  console.log("Demo users successfully seeded.");

  for (const phone of DEMO_PHONES) {
    console.log(`Updated password hash for ${phone}`);
  }

  console.log("All demo users share DEMO_USER_PASSWORD.");
}

try {
  await seedUsers();
} catch (error) {
  console.error("Demo-user seeding failed:", error);
  process.exitCode = 1;
} finally {
  await closePool();
}
