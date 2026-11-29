import { EventEmitter } from "node:events";

import { describe, expect, it } from "vitest";
import pino from "pino";
import type { PoolClient } from "pg";

import { DEFAULT_DATABASE_POOL_SETTINGS } from "./config.js";
import { createPool, requestPoolConfig } from "./database.js";

describe("createPool", () => {
  it("bounds connection establishment and pool acquisition", async () => {
    const pool = createPool("postgres://localhost/sweetroll", pino({ enabled: false }));

    try {
      expect(pool.options.connectionTimeoutMillis).toBe(250);
      expect(pool.options.max).toBe(10);
    } finally {
      await pool.end();
    }
  });

  it("applies configured size and server-side timeouts to the request pool", async () => {
    const pool = createPool("postgres://localhost/sweetroll", pino({ enabled: false }), {
      max: 4,
      connectionTimeoutMs: 1000,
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
    expect(requestPoolConfig("postgres://localhost/sweetroll", DEFAULT_DATABASE_POOL_SETTINGS)).toEqual({
      connectionString: "postgres://localhost/sweetroll",
      connectionTimeoutMillis: 250,
      max: 10,
      statement_timeout: 30_000,
      lock_timeout: 10_000,
      idle_in_transaction_session_timeout: 60_000,
    });
    expect(
      requestPoolConfig("postgres://localhost/sweetroll", {
        ...DEFAULT_DATABASE_POOL_SETTINGS,
        statementTimeoutMs: 0,
        lockTimeoutMs: 0,
        idleInTransactionTimeoutMs: 0,
      }),
    ).toEqual({ connectionString: "postgres://localhost/sweetroll", connectionTimeoutMillis: 250, max: 10 });
  });

  it("survives idle-client errors via the listener instead of throwing", async () => {
    const lines: string[] = [];
    const logger = pino({ base: null, timestamp: false }, { write: (line) => lines.push(line) });
    const pool = createPool("postgres://localhost/sweetroll", logger);

    try {
      expect(() => pool.emit("error", new Error("boom"))).not.toThrow();
      expect(lines.join("\n")).toContain("boom");
    } finally {
      await pool.end();
    }
  });

  it("handles errors on checked-out clients only while they are checked out", async () => {
    const lines: string[] = [];
    const logger = pino({ base: null, timestamp: false }, { write: (line) => lines.push(line) });
    const pool = createPool("postgres://localhost/sweetroll", logger);
    const client = new EventEmitter() as EventEmitter & PoolClient;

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
