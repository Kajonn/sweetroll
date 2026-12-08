import { setTimeout as delay } from "node:timers/promises";

import { Client, type Pool } from "pg";
import pino from "pino";
import { afterEach, describe, expect, it } from "vitest";

import { DEFAULT_DATABASE_POOL_SETTINGS } from "../../src/platform/config.js";
import { createPool } from "../../src/platform/database.js";
import { withTransaction } from "../../src/platform/transactions.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = databaseUrl === undefined ? describe.skip : describe;

// Issue #103: request-pool timeouts are PostgreSQL session settings and the
// shared transaction helper discards a client whose session is gone. Short
// values keep the test fast; production defaults are in config.ts.
const settings = {
  max: 2,
  connectionTimeoutMs: 2_000,
  statementTimeoutMs: 300,
  lockTimeoutMs: 150,
  idleInTransactionTimeoutMs: 400,
};

let pool: Pool | null = null;
let lines: string[] = [];

function makePool(): Pool {
  lines = [];
  const logger = pino({ base: null, timestamp: false }, { write: (line) => lines.push(line) });
  pool = createPool(databaseUrl!, logger, settings);
  return pool;
}

afterEach(async () => {
  await pool?.end();
  pool = null;
});

describeWithDatabase("request pool settings (issue #103)", () => {
  it("sends the configured timeouts on every pooled session", async () => {
    const db = makePool();
    const shown = await db.query<{ statement_timeout: string; lock_timeout: string; idle: string }>(
      `SELECT current_setting('statement_timeout') AS statement_timeout,
              current_setting('lock_timeout') AS lock_timeout,
              current_setting('idle_in_transaction_session_timeout') AS idle`,
    );
    expect(shown.rows[0]).toEqual({ statement_timeout: "300ms", lock_timeout: "150ms", idle: "400ms" });
  });

  it("cancels a slow statement and keeps the rolled-back connection in the pool", async () => {
    const db = makePool();
    await expect(withTransaction(db, (client) => client.query("SELECT pg_sleep(2)"))).rejects.toMatchObject({
      code: "57014",
    });
    expect(db.totalCount).toBe(1);
    expect(db.idleCount).toBe(1);
    await expect(db.query("SELECT 1 AS ok")).resolves.toMatchObject({ rows: [{ ok: 1 }] });
  });

  it("bounds a lock wait with lock_timeout", async () => {
    const db = makePool();
    const holder = new Client({ connectionString: databaseUrl });
    await holder.connect();
    try {
      await holder.query("SELECT pg_advisory_lock(103103)");
      await expect(
        withTransaction(db, (client) => client.query("SELECT pg_advisory_xact_lock(103103)")),
      ).rejects.toMatchObject({ code: "55P03" });
    } finally {
      await holder.end();
    }
    expect(db.idleCount).toBe(1);
  });

  it("survives a session ended by idle_in_transaction_session_timeout and discards that client", async () => {
    const db = makePool();
    const outcome = withTransaction(db, async (client) => {
      await client.query("SELECT 1");
      // Idle inside the transaction past the server's limit: PostgreSQL ends
      // the session while the client is checked out with no query running.
      await delay(1_000);
      await client.query("SELECT 2");
    });
    await expect(outcome).rejects.toThrow();
    expect(lines.join("\n")).toContain("postgres checked-out client error");
    expect(db.totalCount).toBe(0);
    await expect(db.query("SELECT 1 AS ok")).resolves.toMatchObject({ rows: [{ ok: 1 }] });
  });
});

describeWithDatabase("test connections", () => {
  // Issue #111: vitest.config.ts gives every test connection the request
  // pool's production timeouts, including pools and clients tests build
  // themselves.
  it("run with the production request-pool timeouts", async () => {
    const client = new Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      const shown = await client.query<{ statement: string; lock: string; idle: string }>(
        `SELECT (EXTRACT(EPOCH FROM current_setting('statement_timeout')::interval) * 1000)::bigint::text AS statement,
                (EXTRACT(EPOCH FROM current_setting('lock_timeout')::interval) * 1000)::bigint::text AS lock,
                (EXTRACT(EPOCH FROM current_setting('idle_in_transaction_session_timeout')::interval) * 1000)::bigint::text AS idle`,
      );
      expect(shown.rows[0]).toEqual({
        statement: String(DEFAULT_DATABASE_POOL_SETTINGS.statementTimeoutMs),
        lock: String(DEFAULT_DATABASE_POOL_SETTINGS.lockTimeoutMs),
        idle: String(DEFAULT_DATABASE_POOL_SETTINGS.idleInTransactionTimeoutMs),
      });
    } finally {
      await client.end();
    }
  });
});
