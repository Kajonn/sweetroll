import { readFile } from "node:fs/promises";
import type { Client } from "pg";

const INITIALIZATION_LOCK_ID = 1_938_465_725;

/**
 * True once `database/schema.sql` has been applied. db:init uses it to skip an
 * initialized database; /health/ready uses it so a reachable but empty
 * database is not reported ready.
 */
export const SCHEMA_INITIALIZED_SQL = "SELECT to_regclass('users') IS NOT NULL AS initialized";

/** Initialize an empty test database. Schema changes require recreating it. */
export async function initializeDatabase(client: Client): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1)", [INITIALIZATION_LOCK_ID]);
    const result = await client.query<{ initialized: boolean }>(SCHEMA_INITIALIZED_SQL);
    if (result.rows[0]?.initialized !== true) {
      await client.query(await readFile(new URL("../../database/schema.sql", import.meta.url), "utf8"));
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
