import { Pool, type PoolConfig } from "pg";
import type { Logger } from "pino";

import { DEFAULT_DATABASE_POOL_SETTINGS, type DatabasePoolSettings } from "./config.js";

/** node-postgres options for the request pool (issue #103). */
export function requestPoolConfig(databaseUrl: string, settings: DatabasePoolSettings): PoolConfig {
  return {
    connectionString: databaseUrl,
    connectionTimeoutMillis: settings.connectionTimeoutMs,
    max: settings.max,
    // Sent as session settings at connect time; 0 sends nothing, leaving the
    // server or role default in place.
    ...(settings.statementTimeoutMs > 0 ? { statement_timeout: settings.statementTimeoutMs } : {}),
    ...(settings.lockTimeoutMs > 0 ? { lock_timeout: settings.lockTimeoutMs } : {}),
    ...(settings.idleInTransactionTimeoutMs > 0
      ? { idle_in_transaction_session_timeout: settings.idleInTransactionTimeoutMs }
      : {}),
  };
}

export function createPool(
  databaseUrl: string,
  logger: Logger,
  settings: DatabasePoolSettings = DEFAULT_DATABASE_POOL_SETTINGS,
): Pool {
  const pool = new Pool(requestPoolConfig(databaseUrl, settings));
  // I7 hardening: without an "error" listener, node-postgres rethrows
  // idle-client errors uncaught and kills the backend process on abrupt DB
  // loss. The listener only prevents process death (dead idle clients are
  // reaped by pg Pool; fresh connections are dialed on demand), so
  // /health/ready can report 503 and recover instead.
  pool.on("error", (error) => {
    logger.error({ err: error }, "postgres pool idle client error");
  });
  // pg Pool listens for errors only on idle clients. A checked-out client
  // whose session ends between queries (idle_in_transaction_session_timeout,
  // a server restart, a network failure) would otherwise raise an unhandled
  // "error" event and stop the process. Its next query fails instead, and the
  // transaction helpers discard it when ROLLBACK fails.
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
