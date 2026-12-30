import type { ErrorReporter } from "@sweetroll/rules";
import type { Pool, PoolClient } from "pg";
import type { AssetStore } from "./asset-store.ts";
import { pruneReceipts } from "./receipts.ts";

// Removes what is no longer of use: images nothing refers to, and receipts,
// sessions and tokens some days after they stopped working.

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 1000;
const LOCK_NAME = "maintenance";

export type MaintenanceDependencies = {
  readonly pool: Pool;
  readonly assets: Pick<AssetStore, "sweep">;
  readonly reportError: ErrorReporter;
};

const pruneCredentials =
  (table: "sessions" | "personal_access_tokens") =>
  async (tx: PoolClient, cutoff: Date): Promise<number> => {
    const { rowCount } = await tx.query(
      `DELETE FROM ${table} WHERE id IN (
         SELECT id FROM ${table} WHERE expires_at < $1 OR revoked_at < $1 LIMIT $2
       )`,
      [cutoff, BATCH_SIZE],
    );
    return rowCount ?? 0;
  };

const pruners = [
  (tx: PoolClient, cutoff: Date) => pruneReceipts(tx, cutoff, BATCH_SIZE),
  pruneCredentials("sessions"),
  pruneCredentials("personal_access_tokens"),
];

/** Runs once, in batches. Returns false when another replica is at it. */
export async function runMaintenance(deps: MaintenanceDependencies, now = new Date()): Promise<boolean> {
  const client = await deps.pool.connect();
  let failed: Error | undefined;
  try {
    const { rows } = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
      [LOCK_NAME],
    );
    if (rows[0]?.locked !== true) return false;
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    for (const prune of pruners) {
      while ((await prune(client, cutoff)) === BATCH_SIZE);
    }
    await deps.assets.sweep(now);
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [LOCK_NAME]);
    return true;
  } catch (error) {
    failed = error as Error;
    throw error;
  } finally {
    // A connection that failed is closed, which also gives the lock back.
    client.release(failed);
  }
}

/** Repeats the maintenance every `intervalMs`; returns the function that stops it. */
export function startMaintenance(deps: MaintenanceDependencies, intervalMs: number): () => Promise<void> {
  if (intervalMs === 0) return async () => {};
  let running: Promise<unknown> = Promise.resolve();
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    running = runMaintenance(deps)
      .catch((error: unknown) => deps.reportError(error, { operation: "maintenance" }))
      .finally(() => {
        busy = false;
      });
  }, intervalMs);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
