import { readFile } from "node:fs/promises";
import type pg from "pg";

const SCHEMA_FILE = new URL("../../schema/schema.sql", import.meta.url);
const INITIALIZATION_LOCK_ID = 1_938_465_726;

/** True once the schema baseline has been applied. */
export const SCHEMA_READY_SQL = "SELECT to_regclass('schema_info') IS NOT NULL AS ready";

export async function readSchema(): Promise<string> {
  return readFile(SCHEMA_FILE, "utf8");
}

/**
 * Applies the schema baseline to an empty database, once. Concurrent callers
 * serialize on an advisory lock, so two starting processes cannot both apply it.
 * When `runtimeRole` is given, that role gets row access but no schema rights.
 */
export async function initializeDatabase(
  client: pg.ClientBase,
  runtimeRole?: string,
): Promise<"created" | "existing"> {
  await client.query("BEGIN");
  try {
    await client.query("SELECT pg_advisory_xact_lock($1)", [INITIALIZATION_LOCK_ID]);
    const ready = await client.query<{ ready: boolean }>(SCHEMA_READY_SQL);
    const outcome = ready.rows[0]?.ready === true ? "existing" : "created";
    if (outcome === "created") await client.query(await readSchema());
    if (runtimeRole !== undefined) await grantRuntimeAccess(client, runtimeRole);
    await client.query("COMMIT");
    return outcome;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

async function grantRuntimeAccess(client: pg.ClientBase, role: string): Promise<void> {
  const quoted = (await client.query<{ name: string }>("SELECT quote_ident($1) AS name", [role])).rows[0]
    ?.name;
  if (quoted === undefined) throw new Error("Could not quote the runtime role name");
  await client.query(`GRANT USAGE ON SCHEMA public TO ${quoted}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${quoted}`);
  // A published package is final: the server may only change its lifecycle.
  await client.query(`REVOKE UPDATE, DELETE ON system_versions FROM ${quoted}`);
  await client.query(`GRANT UPDATE (lifecycle) ON system_versions TO ${quoted}`);
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${quoted}`);
}

/** The one method readiness needs; a pool, a client or a test stub. */
export type SqlRunner = { query: (text: string) => Promise<{ rows: unknown[] }> };

export async function isSchemaReady(runner: SqlRunner): Promise<boolean> {
  const result = await runner.query(SCHEMA_READY_SQL);
  return (result.rows[0] as { ready?: unknown } | undefined)?.ready === true;
}
