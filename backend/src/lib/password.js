import bcrypt from "bcrypt";

const SALT_ROUNDS = 12;

// Used to perform a bcrypt comparison when a phone number doesn't exist.
// defence against timing based attacks
const DUMMY_PASSWORD = "sentinelpay-dummy-password-never-valid";

let dummyHashPromise;

function getDummyHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = bcrypt.hash(DUMMY_PASSWORD, SALT_ROUNDS);
  }

  return dummyHashPromise;
}

// Convert a plain-text password into a bcrypt hash.
export async function hashPassword(password) {
  return bcrypt.hash(password, SALT_ROUNDS);
}

// Verify a password against its stored hash.
export async function verifyPassword(password, storedHash) {
    // check hash validity
  const validHash =
    typeof storedHash === "string" &&
    /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(storedHash);

  const hash = validHash ? storedHash : await getDummyHash();

  const matches = await bcrypt.compare(password, hash);

  // A dummy-hash match must never authenticate a user.
  return validHash && matches;
}
