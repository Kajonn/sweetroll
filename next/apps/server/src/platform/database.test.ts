import { EventEmitter } from "node:events";
import type pg from "pg";
import { pino } from "pino";
import { describe, expect, it } from "vitest";

import { DEFAULT_POOL_SETTINGS } from "./config.ts";
import { createPool, poolConfig } from "./database.ts";

const URL = "postgres://localhost/sweetroll";

function capture() {
  const lines: string[] = [];
  return {
    lines,
    logger: pino({ base: null, timestamp: false }, { write: (line: string) => lines.push(line) }),
  };
}

describe("createPool", () => {
  it("applies the pool size and server-side timeouts", async () => {
    const pool = createPool(URL, pino({ enabled: false }), {
      max: 4,
      connectTimeoutMs: 1000,
      statementTimeoutMs: 15_000,
      lockTimeoutMs: 2_000,
      idleInTransactionTimeoutMs: 45_000,
    });
    try {
      expect(pool.options).toMatchObject({
        max: 4,
        connectionTimeoutMillis: 1000,
        statement_timeout: 15_000,
        lock_timeout: 2_000,
        idle_in_transaction_session_timeout: 45_000,
      });
    } finally {
      await pool.end();
    }
  });

  it("sends the default timeouts and leaves a 0 setting to the server", () => {
    expect(poolConfig(URL, DEFAULT_POOL_SETTINGS)).toEqual({
      connectionString: URL,
      connectionTimeoutMillis: 2_000,
      max: 10,
      statement_timeout: 30_000,
      lock_timeout: 10_000,
      idle_in_transaction_session_timeout: 60_000,
    });
    expect(
      poolConfig(URL, {
        ...DEFAULT_POOL_SETTINGS,
        statementTimeoutMs: 0,
        lockTimeoutMs: 0,
        idleInTransactionTimeoutMs: 0,
      }),
    ).toEqual({ connectionString: URL, connectionTimeoutMillis: 2_000, max: 10 });
  });

  it("logs idle-client errors instead of throwing", async () => {
    const { lines, logger } = capture();
    const pool = createPool(URL, logger);
    try {
      expect(() => pool.emit("error", new Error("boom"))).not.toThrow();
      expect(lines.join("\n")).toContain("boom");
    } finally {
      await pool.end();
    }
  });

  it("handles errors on checked-out clients only while they are checked out", async () => {
    const { lines, logger } = capture();
    const pool = createPool(URL, logger);
    const client = new EventEmitter() as EventEmitter & pg.PoolClient;
    try {
      // An EventEmitter without an "error" listener throws, which would stop the process.
      expect(() => client.emit("error", new Error("before acquire"))).toThrow("before acquire");
      pool.emit("acquire", client);
      expect(() => client.emit("error", new Error("idle-in-transaction timeout"))).not.toThrow();
      expect(lines.join("\n")).toContain("idle-in-transaction timeout");
      pool.emit("release", undefined, client);
      expect(client.listenerCount("error")).toBe(0);
    } finally {
      await pool.end();
    }
  });
});
