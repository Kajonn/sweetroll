import { isIP } from "node:net";

// Process configuration, read once from the environment at startup. Invalid
// values stop the process with a message that names the variable.

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type NodeEnv = "development" | "production" | "test";

export type DatabasePoolSettings = {
  max: number;
  /** The wait for a free or a new connection. */
  connectTimeoutMs: number;
  /** 0 leaves the timeout to the PostgreSQL server or role default. */
  statementTimeoutMs: number;
  lockTimeoutMs: number;
  idleInTransactionTimeoutMs: number;
};

/**
 * Which sign-in routes exist. `dev` and `test-auth` accept the deterministic
 * development codes; `locked` serves no development sign-in at all.
 */
export type AuthMode = "dev" | "test-auth" | "locked";

export type AuthSettings = {
  mode: AuthMode;
  sessionTtlDays: number;
  /** Secure cookies use the `__Host-` prefix and are sent only over HTTPS. */
  cookieSecure: boolean;
  /** Origins besides the request's own host that may send cookie-authenticated writes. */
  allowedOrigins: readonly string[];
  /**
   * Whether personal access tokens can be issued and used. Off in production
   * by default: with only development sign-in, a hosted server should not
   * hand out long-lived credentials.
   */
  personalTokens: boolean;
};

export type ImageSettings = {
  /** A durable directory that is backed up together with the database. */
  directory: string;
  /** The ClamAV daemon. `off` accepts images unscanned and is refused in production; without a scanner every upload is refused. */
  scanner: { host: string; port: number } | "off" | undefined;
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
  /** Addresses and CIDR ranges of the proxies in front, whose `X-Forwarded-For` is believed. */
  trustedProxies: readonly string[];
  /** Bearer token for /metrics; metrics are not served without one. */
  metricsToken: string | undefined;
  auth: AuthSettings;
  images: ImageSettings;
  /** The folder of the built web client; without it only the API is served. */
  webClientDirectory: string | undefined;
  /** Whether rolls can be made with simulated dice. */
  simulatedDice: boolean;
  /** How often old records and unused images are removed; 0 turns it off. */
  pruneIntervalMs: number;
};

export const DEFAULT_POOL_SETTINGS: DatabasePoolSettings = Object.freeze({
  max: 10,
  connectTimeoutMs: 2_000,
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

function flag(env: Env, name: string, fallback: boolean): boolean {
  const value = env[name];
  if (value === undefined || value.length === 0) return fallback;
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  throw new ConfigError(`${name} must be true, false, 1 or 0`);
}

function imageScanner(env: Env, nodeEnv: NodeEnv): ImageSettings["scanner"] {
  if (!flag(env, "SWEETROLL_IMAGE_SCANNING", true)) {
    if (nodeEnv === "production") {
      throw new ConfigError("SWEETROLL_IMAGE_SCANNING cannot be turned off in production");
    }
    return "off";
  }
  const host = text(env, "SWEETROLL_CLAMD_HOST", "");
  return host === "" ? undefined : { host, port: integer(env, "SWEETROLL_CLAMD_PORT", 3310, 1, 65_535) };
}

/** Entries such as `10.0.0.0/8` or `::1`. */
function proxies(env: Env, name: string): string[] {
  const entries = (env[name] ?? "").split(",").map((entry) => entry.trim());
  return entries
    .filter((entry) => entry !== "")
    .map((entry) => {
      const [address = "", bits, ...rest] = entry.split("/");
      const version = isIP(address);
      const whole = version === 4 ? 32 : 128;
      const range = bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) <= whole);
      if (version === 0 || !range || rest.length > 0) {
        throw new ConfigError(
          `${name} must list IP addresses or ranges such as 10.0.0.0/8, separated by commas`,
        );
      }
      return entry;
    });
}

function origins(env: Env, name: string): string[] {
  const raw = env[name];
  if (raw === undefined || raw.trim().length === 0) return [];
  return raw.split(",").map((entry) => {
    const value = entry.trim();
    let parsed: URL | undefined;
    try {
      parsed = new URL(value);
    } catch {
      parsed = undefined;
    }
    if (!parsed || parsed.origin !== value || !["http:", "https:"].includes(parsed.protocol)) {
      throw new ConfigError(`${name} must list origins such as https://example.com, separated by commas`);
    }
    return value;
  });
}

export function resolveAuthMode(nodeEnv: NodeEnv, testAuth: boolean): AuthMode {
  if (nodeEnv !== "production") return "dev";
  return testAuth ? "test-auth" : "locked";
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
    trustedProxies: proxies(env, "TRUSTED_PROXY_CIDRS"),
    metricsToken: metricsToken === undefined || metricsToken.length === 0 ? undefined : metricsToken,
    auth: {
      mode: resolveAuthMode(nodeEnv, flag(env, "SWEETROLL_TEST_AUTH", false)),
      sessionTtlDays: integer(env, "SESSION_TTL_DAYS", 30, 1, 365),
      cookieSecure: flag(env, "COOKIE_SECURE", nodeEnv === "production"),
      allowedOrigins: origins(env, "ALLOWED_ORIGINS"),
      personalTokens: flag(env, "SWEETROLL_PERSONAL_TOKENS", nodeEnv !== "production"),
    },
    images: {
      directory: text(env, "SWEETROLL_MEDIA_DIR", "data/media"),
      scanner: imageScanner(env, nodeEnv),
    },
    webClientDirectory: text(env, "SWEETROLL_WEB_DIR", "") || undefined,
    simulatedDice: flag(env, "SWEETROLL_PHYSICAL_DICE", false),
    pruneIntervalMs: integer(env, "SWEETROLL_PRUNE_INTERVAL_MS", 3_600_000, 0, 86_400_000),
  };
}
