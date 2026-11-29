import type { Pool, PoolClient } from "pg";

export type TransactionIsolation = "read committed" | "repeatable read" | "serializable";

export type TransactionOptions = {
  /** Omitted: the session default (READ COMMITTED). */
  isolation?: TransactionIsolation;
  readOnly?: boolean;
};

/** The pool surface the helpers use (a pg Pool, or a test stub). */
export type TransactionPool = Pick<Pool, "connect">;

/** The BEGIN statement for these options, e.g. `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`. */
export function beginStatement(options: TransactionOptions = {}): string {
  let statement = "BEGIN";
  if (options.isolation !== undefined) statement += ` ISOLATION LEVEL ${options.isolation.toUpperCase()}`;
  if (options.readOnly === true) statement += " READ ONLY";
  return statement;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

/**
 * Runs `work` in one transaction on one pooled connection (issue #103).
 *
 * The value of `work` is returned after COMMIT. Any failure (BEGIN, `work`
 * or COMMIT) rolls back and rethrows the original error, even when ROLLBACK
 * itself fails. A client whose ROLLBACK failed is in an unknown state, so it
 * is released with that error and the pool discards it instead of reusing it.
 * A successful ROLLBACK leaves the connection idle and reusable.
 */
export async function withTransaction<T>(
  pool: TransactionPool,
  work: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const client = await pool.connect();
  let discard: Error | undefined;
  try {
    await client.query(beginStatement(options));
    const value = await work(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      discard = asError(rollbackError);
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

/**
 * `withTransaction` with `BEGIN ... READ ONLY`: writes fail inside `work`.
 * Under the default READ COMMITTED each statement takes its own snapshot;
 * pass `isolation: "repeatable read"` for one snapshot across statements.
 */
export function withReadOnlyTransaction<T>(
  pool: TransactionPool,
  work: (client: PoolClient) => Promise<T>,
  options: Omit<TransactionOptions, "readOnly"> = {},
): Promise<T> {
  return withTransaction(pool, work, { ...options, readOnly: true });
}
