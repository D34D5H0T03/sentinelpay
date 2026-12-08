import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

process.env.NODE_ENV ??= "test";
process.env.DB_HOST ??= "127.0.0.1";
process.env.DB_PORT ??= "3306";
process.env.DB_USER ??= "sentinel_app";
process.env.DB_PASSWORD ??= "test_password";
process.env.DB_NAME ??= "sentinelpay";
process.env.DB_TIMEZONE ??= "+06:00";
process.env.JWT_SECRET ??= "test-jwt-secret-at-least-32-bytes-long";

const { buildEnv } = await import("../../src/config/env.js");
const { buildSslConfig } = await import("../../src/config/db.js");

function baseEnv(overrides = {}) {
  return {
    NODE_ENV: "development",
    DB_HOST: "127.0.0.1",
    DB_PORT: "3306",
    DB_USER: "sentinel_app",
    DB_PASSWORD: "test_password",
    DB_NAME: "sentinelpay",
    DB_TIMEZONE: "+06:00",
    JWT_SECRET: "test-jwt-secret-at-least-32-bytes-long",
    ...overrides,
  };
}

test("buildEnv defaults DB_SSL to false and DB_SSL_REJECT_UNAUTHORIZED to true", () => {
  const cfg = buildEnv(baseEnv());
  assert.equal(cfg.dbSsl, false);
  assert.equal(cfg.dbSslCa, null);
  assert.equal(cfg.dbSslRejectUnauthorized, true);
  assert.equal(buildSslConfig(cfg), undefined);
});

test("buildEnv rejects invalid boolean strings for DB_SSL flags", () => {
  assert.throws(
    () => buildEnv(baseEnv({ DB_SSL: "yes" })),
    /Invalid environment variable: DB_SSL/,
  );
  assert.throws(
    () => buildEnv(baseEnv({ DB_SSL_REJECT_UNAUTHORIZED: "0" })),
    /Invalid environment variable: DB_SSL_REJECT_UNAUTHORIZED/,
  );
});

test("buildEnv forbids DB_SSL_REJECT_UNAUTHORIZED=false in production", () => {
  assert.throws(
    () =>
      buildEnv(
        baseEnv({
          NODE_ENV: "production",
          DB_SSL: "true",
          DB_SSL_REJECT_UNAUTHORIZED: "false",
        }),
      ),
    /DB_SSL_REJECT_UNAUTHORIZED cannot be false in production/,
  );
});

test("buildEnv validates DB_SSL_CA path and buildSslConfig reads PEM contents", () => {
  assert.throws(
    () =>
      buildEnv(
        baseEnv({
          DB_SSL: "true",
          DB_SSL_CA: "/nonexistent/ca.pem",
        }),
      ),
    /DB_SSL_CA file not found/,
  );

  const tmpCa = path.join(os.tmpdir(), `sentinelpay-ca-${Date.now()}.pem`);
  fs.writeFileSync(tmpCa, "-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----\n");

  try {
    const cfg = buildEnv(
      baseEnv({
        NODE_ENV: "production",
        DB_SSL: "true",
        DB_SSL_CA: tmpCa,
        DB_SSL_REJECT_UNAUTHORIZED: "true",
      }),
    );

    const ssl = buildSslConfig(cfg);
    assert.deepEqual(ssl, {
      rejectUnauthorized: true,
      ca: "-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----\n",
    });
  } finally {
    fs.unlinkSync(tmpCa);
  }
});
