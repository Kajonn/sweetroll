// Process configuration, read once from the environment at startup. Invalid
// values stop the process with a message that names the variable.

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type NodeEnv = "development" | "production" | "test";

export type DatabasePoolSettings = {
  max: number;
  connectTimeoutMs: number;
  /** 0 leaves the timeout to the PostgreSQL server or role default. */
  statementTimeoutMs: number;
  lockTimeoutMs: number;
  idleInTransactionTimeoutMs: number;
};

export type Config = {
  nodeEnv: NodeEnv;
  host: string;
  port: number;
  logLevel: LogLevel;
  /** The runtime role: reads and writes rows, owns no schema. */
  databaseUrl: string;
  pool: DatabasePoolSettings;
  /** Seeds authoritative dice; at least 32 characters. */
  rollSecret: string;
  /** Bearer token for /metrics; metrics are not served without one. */
  metricsToken: string | undefined;
};

export const DEFAULT_POOL_SETTINGS: DatabasePoolSettings = Object.freeze({
  max: 10,
  connectTimeoutMs: 250,
  statementTimeoutMs: 30_000,
  lockTimeoutMs: 10_000,
  idleInTransactionTimeoutMs: 60_000,
});

type Env = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  override name = "ConfigError";
}

function text(env: Env, name: string, fallback?: string): string {
  const value = env[name];
  if (value !== undefined && value.length > 0) return value;
  if (fallback !== undefined) return fallback;
  throw new ConfigError(`${name} is required`);
}

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw.length === 0) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

function oneOf<T extends string>(env: Env, name: string, allowed: readonly T[], fallback: T): T {
  const value = env[name];
  if (value === undefined || value.length === 0) return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new ConfigError(`${name} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

export function loadConfig(env: Env = process.env): Config {
  const nodeEnv = oneOf<NodeEnv>(env, "NODE_ENV", ["development", "production", "test"], "development");
  const rollSecret = text(env, "AUTHORITATIVE_ROLL_SECRET");
  if (rollSecret.length < 32)
    throw new ConfigError("AUTHORITATIVE_ROLL_SECRET must be at least 32 characters");
  const metricsToken = env.METRICS_TOKEN;
  if (metricsToken !== undefined && metricsToken.length > 0 && metricsToken.length < 32) {
    throw new ConfigError("METRICS_TOKEN must be at least 32 characters");
  }
  return {
    nodeEnv,
    host: text(env, "HOST", "0.0.0.0"),
    port: integer(env, "PORT", 3000, 1, 65_535),
    logLevel: oneOf(env, "LOG_LEVEL", LOG_LEVELS, "info"),
    databaseUrl: text(env, "DATABASE_URL"),
    pool: {
      max: integer(env, "DATABASE_POOL_MAX", DEFAULT_POOL_SETTINGS.max, 1, 1000),
      connectTimeoutMs: integer(
        env,
        "DATABASE_CONNECT_TIMEOUT_MS",
        DEFAULT_POOL_SETTINGS.connectTimeoutMs,
        1,
        60_000,
      ),
      statementTimeoutMs: integer(
        env,
        "DATABASE_STATEMENT_TIMEOUT_MS",
        DEFAULT_POOL_SETTINGS.statementTimeoutMs,
        0,
        3_600_000,
      ),
      lockTimeoutMs: integer(
        env,
        "DATABASE_LOCK_TIMEOUT_MS",
        DEFAULT_POOL_SETTINGS.lockTimeoutMs,
        0,
        3_600_000,
      ),
      idleInTransactionTimeoutMs: integer(
        env,
        "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS",
        DEFAULT_POOL_SETTINGS.idleInTransactionTimeoutMs,
        0,
        3_600_000,
      ),
    },
    rollSecret,
    metricsToken: metricsToken === undefined || metricsToken.length === 0 ? undefined : metricsToken,
  };
}
