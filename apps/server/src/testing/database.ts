import { randomBytes } from "node:crypto";
import pg from "pg";

import { initializeDatabase } from "../platform/schema.ts";

/** Set in CI and locally to a PostgreSQL role that may create databases. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const hasTestDatabase = TEST_DATABASE_URL !== undefined && TEST_DATABASE_URL.length > 0;

export type TestDatabase = { url: string; pool: pg.Pool; drop(): Promise<void> };

/**
 * Creates a fresh database with the schema baseline applied. Each test file
 * gets its own, so files run in parallel without sharing rows.
 */
export async function createTestDatabase(options: { initialize?: boolean } = {}): Promise<TestDatabase> {
  if (!hasTestDatabase || TEST_DATABASE_URL === undefined) throw new Error("TEST_DATABASE_URL is not set");
  const name = `sweetroll_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 5 });
  if (options.initialize !== false) {
    const client = await pool.connect();
    try {
      await initializeDatabase(client);
    } finally {
      client.release();
    }
  }
  return {
    url: url.toString(),
    pool,
    async drop() {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await cleanup.connect();
      try {
        await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleanup.end();
      }
    },
  };
}

/** Inserts an active user and returns its ID, for tests that need a real actor. */
export async function insertUser(pool: pg.Pool, displayName = "Test User"): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    "INSERT INTO users (display_name) VALUES ($1) RETURNING id",
    [displayName],
  );
  return (rows[0] as { id: string }).id;
}
