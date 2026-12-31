import { describe, expect, it } from "vitest";
import type { PoolClient } from "pg";

import {
  beginStatement,
  withReadOnlyTransaction,
  withTransaction,
  type TransactionPool,
} from "./transactions.ts";

type FakeClient = {
  statements: string[];
  released: unknown[];
  client: PoolClient;
};

/** A client stub that records statements and fails the listed ones. */
function fakeClient(failures: Record<string, Error> = {}): FakeClient {
  const statements: string[] = [];
  const released: unknown[] = [];
  const client = {
    async query(text: string) {
      statements.push(text);
      const failure = failures[text];
      if (failure !== undefined) throw failure;
      return { rows: [], rowCount: 0 };
    },
    release(error?: unknown) {
      released.push(error);
    },
  } as unknown as PoolClient;
  return { statements, released, client };
}

function poolOf(fake: FakeClient): TransactionPool {
  return { connect: async () => fake.client } as unknown as TransactionPool;
}

describe("beginStatement", () => {
  it("matches the BEGIN statements the modules used", () => {
    expect(beginStatement()).toBe("BEGIN");
    expect(beginStatement({ readOnly: true })).toBe("BEGIN READ ONLY");
    expect(beginStatement({ isolation: "repeatable read", readOnly: true })).toBe(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    expect(beginStatement({ isolation: "serializable" })).toBe("BEGIN ISOLATION LEVEL SERIALIZABLE");
  });
});

describe("withTransaction", () => {
  it("commits and releases the client for reuse", async () => {
    const fake = fakeClient();
    await expect(
      withTransaction(poolOf(fake), async (client) => {
        await client.query("SELECT 1");
        return "value";
      }),
    ).resolves.toBe("value");
    expect(fake.statements).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(fake.released).toEqual([undefined]);
  });

  it("rolls back a failed transaction and keeps the healthy client", async () => {
    const fake = fakeClient();
    const failure = new Error("conflict");
    await expect(
      withTransaction(poolOf(fake), async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(fake.statements).toEqual(["BEGIN", "ROLLBACK"]);
    expect(fake.released).toEqual([undefined]);
  });

  it("keeps the original error and discards the client when ROLLBACK fails", async () => {
    const rollbackFailure = new Error("Connection terminated unexpectedly");
    const fake = fakeClient({ ROLLBACK: rollbackFailure });
    const failure = new Error("statement failed");
    await expect(
      withTransaction(poolOf(fake), async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(fake.statements).toEqual(["BEGIN", "ROLLBACK"]);
    expect(fake.released).toEqual([rollbackFailure]);
  });

  it("rolls back after a failed COMMIT and reports the COMMIT error", async () => {
    const commitFailure = new Error("could not serialize access");
    const fake = fakeClient({ COMMIT: commitFailure });
    await expect(withTransaction(poolOf(fake), async () => "value")).rejects.toBe(commitFailure);
    expect(fake.statements).toEqual(["BEGIN", "COMMIT", "ROLLBACK"]);
    expect(fake.released).toEqual([undefined]);
  });

  it("discards the client when BEGIN and ROLLBACK both fail, without running work", async () => {
    const broken = new Error("Client has encountered a connection error and is not queryable");
    const fake = fakeClient({ BEGIN: broken, ROLLBACK: broken });
    let ran = false;
    await expect(
      withTransaction(poolOf(fake), async () => {
        ran = true;
      }),
    ).rejects.toBe(broken);
    expect(ran).toBe(false);
    expect(fake.released).toEqual([broken]);
  });

  it("wraps a non-Error ROLLBACK failure before passing it to release", async () => {
    const fake = fakeClient();
    const query = fake.client.query.bind(fake.client) as (text: string) => Promise<unknown>;
    (fake.client as unknown as { query: (text: string) => Promise<unknown> }).query = async (
      text: string,
    ) => {
      if (text === "ROLLBACK") throw "socket closed";
      return query(text);
    };
    await expect(
      withTransaction(poolOf(fake), async () => {
        throw new Error("failed");
      }),
    ).rejects.toThrow("failed");
    expect(fake.released).toHaveLength(1);
    expect(fake.released[0]).toBeInstanceOf(Error);
    expect((fake.released[0] as Error).message).toBe("socket closed");
  });

  it("does not release a client it never acquired", async () => {
    const unavailable = new Error("timeout exceeded when trying to connect");
    const pool = {
      connect: async () => {
        throw unavailable;
      },
    } as unknown as TransactionPool;
    await expect(withTransaction(pool, async () => "value")).rejects.toBe(unavailable);
  });
});

describe("withReadOnlyTransaction", () => {
  it("uses BEGIN READ ONLY, optionally with an isolation level", async () => {
    const fake = fakeClient();
    await withReadOnlyTransaction(poolOf(fake), async () => undefined);
    await withReadOnlyTransaction(poolOf(fake), async () => undefined, { isolation: "repeatable read" });
    expect(fake.statements).toEqual([
      "BEGIN READ ONLY",
      "COMMIT",
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
      "COMMIT",
    ]);
  });

  it("keeps the original error and discards the client when ROLLBACK fails", async () => {
    const rollbackFailure = new Error("Connection terminated unexpectedly");
    const fake = fakeClient({ ROLLBACK: rollbackFailure });
    const failure = new Error("read failed");
    await expect(
      withReadOnlyTransaction(poolOf(fake), async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);
    expect(fake.statements).toEqual(["BEGIN READ ONLY", "ROLLBACK"]);
    expect(fake.released).toEqual([rollbackFailure]);
  });
});
