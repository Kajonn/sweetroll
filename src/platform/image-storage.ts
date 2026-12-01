import { unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PoolClient } from "pg";

/** Private runtime bytes. Deployment must mount and verify a durable volume. */
export function resolveMediaRoot(): string {
  const override = process.env.SWEETROLL_MEDIA_DIR;
  if (override) return resolve(override);
  return resolve(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "data",
    "media",
  );
}

/**
 * Design 7.8 (issue #102): runs one `DELETE … RETURNING storage_key` that
 * releases an asset nothing references, inside a savepoint. The statement's
 * own reference check comes first; a RESTRICT foreign-key violation (for
 * example a reference committed concurrently) keeps the asset and leaves the
 * caller's transaction usable. Returns the released storage key, if any.
 *
 * Call it after the caller removed its own link, in a transaction that
 * explicitly selects READ COMMITTED (it refuses any other isolation level). Release checks of one asset are serialized by a transaction
 * advisory lock: two transactions that each drop one of the last two links
 * would otherwise both still see the other's uncommitted link and both keep
 * the asset. The second waits until the first commits, and its DELETE then
 * takes a fresh snapshot that sees the committed removal.
 */
export async function deleteUnreferencedAsset(
  client: PoolClient,
  sql: string,
  id: string,
  /**
   * Runs first, in the same savepoint, to drop references that must not keep
   * an otherwise unreferenced asset. It is rolled back when the asset stays.
   */
  beforeDelete?: string,
): Promise<string | null> {
  const { rows } = await client.query<{ isolation: string }>(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0)), current_setting('transaction_isolation') AS isolation",
    [`image-asset-release:${id}`],
  );
  // Under REPEATABLE READ or SERIALIZABLE the DELETE below would reuse the
  // transaction's first snapshot and could keep an asset nothing references.
  if (rows[0]?.isolation !== "read committed") {
    throw new Error(`Image asset release requires a READ COMMITTED transaction, not ${rows[0]?.isolation ?? "unknown"}.`);
  }
  await client.query("SAVEPOINT release_image_asset");
  try {
    if (beforeDelete !== undefined) await client.query(beforeDelete, [id]);
    const row = (await client.query<{ storage_key: string }>(sql, [id])).rows[0];
    // Still retained: undo the preparation so its references stay intact.
    if (row === undefined && beforeDelete !== undefined) await client.query("ROLLBACK TO SAVEPOINT release_image_asset");
    await client.query("RELEASE SAVEPOINT release_image_asset");
    return row?.storage_key ?? null;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT release_image_asset");
    await client.query("RELEASE SAVEPOINT release_image_asset");
    if ((error as { code?: string }).code === "23503") return null;
    throw error;
  }
}

/**
 * Removes the original and thumbnail of released assets. Call only after the
 * row deletes have committed: a rolled-back release must keep its bytes.
 * Best effort, because the metadata row is the source of truth: a file left
 * behind can no longer be served, and a missing one is already converged.
 */
export async function removeAssetFiles(
  directory: string,
  storageKeys: readonly string[],
): Promise<void> {
  for (const key of storageKeys)
    for (const name of [key, `${key}.thumb.webp`])
      await unlink(join(resolveMediaRoot(), directory, name)).catch(() => {});
}
