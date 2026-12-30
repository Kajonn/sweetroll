import pg from "pg";
import type { Logger } from "pino";

import { DEFAULT_POOL_SETTINGS, type DatabasePoolSettings } from "./config.ts";

/** What a single query needs: the pool, or a client inside a transaction. */
export type Queryable = Pick<pg.PoolClient, "query">;

/** node-postgres options for the request pool. */
export function poolConfig(databaseUrl: string, settings: DatabasePoolSettings): pg.PoolConfig {
  return {
    connectionString: databaseUrl,
    connectionTimeoutMillis: settings.connectTimeoutMs,
    max: settings.max,
    // Sent as session settings at connect time. A slow query or a waiting lock
    // can then never hold a pooled connection indefinitely. 0 sends nothing.
    ...(settings.statementTimeoutMs > 0 ? { statement_timeout: settings.statementTimeoutMs } : {}),
    ...(settings.lockTimeoutMs > 0 ? { lock_timeout: settings.lockTimeoutMs } : {}),
    ...(settings.idleInTransactionTimeoutMs > 0
      ? { idle_in_transaction_session_timeout: settings.idleInTransactionTimeoutMs }
      : {}),
  };
}

export function createPool(
  databaseUrl: string,
  logger: Pick<Logger, "error" | "warn">,
  settings: DatabasePoolSettings = DEFAULT_POOL_SETTINGS,
): pg.Pool {
  const pool = new pg.Pool(poolConfig(databaseUrl, settings));
  // Without a listener, node-postgres rethrows idle-client errors and stops
  // the process when the database goes away. The pool replaces dead clients
  // on demand, so readiness can report 503 and recover instead.
  pool.on("error", (error) => {
    logger.error({ err: error }, "postgres idle client error");
  });
  // The pool listens only on idle clients. A checked-out client whose session
  // ends between queries would raise an unhandled error; its next query fails
  // instead, and withTransaction discards it when ROLLBACK fails.
  const onCheckedOutClientError = (error: Error) => {
    logger.warn({ err: error }, "postgres checked-out client error");
  };
  pool.on("acquire", (client) => {
    client.on("error", onCheckedOutClientError);
  });
  pool.on("release", (_error, client) => {
    client.removeListener("error", onCheckedOutClientError);
  });
  return pool;
}
