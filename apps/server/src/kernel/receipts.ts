import { createHash } from "node:crypto";
import { canonicalize } from "json-canonicalize";
import type { Pool, PoolClient } from "pg";
import type { Queryable } from "../platform/database.ts";

/** How long a successful command can be replayed by retrying with its key. */
export const RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Any text with a visible character that PostgreSQL can store. */
const KEY_PATTERN = /^(?=.*\S)[^\0]{1,200}$/s;

export function isValidIdempotencyKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

/** SHA-256 of the canonical JSON of the command kind and its input. */
export function inputHash(kind: string, input: unknown): string {
  return createHash("sha256").update(canonicalize({ kind, input })).digest("hex");
}

export type ReceiptKey = { readonly userId: string; readonly idempotencyKey: string };

export type StoredReceipt = { readonly inputHash: string; readonly result: unknown };

/**
 * Waits until no other transaction is running a command with this key, so a
 * concurrent retry sees the first attempt's receipt instead of running twice.
 * The lock is released at commit or rollback.
 */
export async function lockReceiptKey(tx: PoolClient, key: ReceiptKey): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `receipt:${key.userId}:${key.idempotencyKey}`,
  ]);
}

export async function findReceipt(tx: Queryable, key: ReceiptKey): Promise<StoredReceipt | undefined> {
  const { rows } = await tx.query<{ input_hash: string; result: unknown }>(
    "SELECT input_hash, result FROM command_receipts WHERE user_id = $1 AND idempotency_key = $2",
    [key.userId, key.idempotencyKey],
  );
  const row = rows[0];
  return row && { inputHash: row.input_hash, result: row.result };
}

export async function storeReceipt(
  tx: PoolClient,
  key: ReceiptKey,
  receipt: { kind: string; inputHash: string; resultJson: string; expiresAt: Date },
): Promise<void> {
  await tx.query(
    `INSERT INTO command_receipts (user_id, idempotency_key, command_kind, input_hash, result, expires_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [key.userId, key.idempotencyKey, receipt.kind, receipt.inputHash, receipt.resultJson, receipt.expiresAt],
  );
}

/** Deletes receipts that expired before `cutoff`; returns how many went. */
export async function pruneReceipts(
  runner: Pool | PoolClient,
  cutoff: Date,
  batchSize = 1000,
): Promise<number> {
  const result = await runner.query(
    `DELETE FROM command_receipts WHERE ctid IN (
       SELECT ctid FROM command_receipts WHERE expires_at < $1 LIMIT $2
     )`,
    [cutoff, batchSize],
  );
  return result.rowCount ?? 0;
}
