const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export type NodeEnv = "development" | "production" | "test";

export type CampaignLimits = {
  /** Default page size for campaign and member lists. */
  pageDefault: number;
  /** Maximum page size for campaign and member lists. */
  pageMax: number;
  /** Maximum active members per campaign (supported load-test bound). */
  maxMembers: number;
  /** Maximum attached characters per campaign (supported load-test bound). */
  maxAttachedCharacters: number;
  /** Maximum campaign title length in characters. */
  maxTitleLength: number;
  /** Maximum campaign description length in characters. */
  maxDescriptionLength: number;
  /** Default invitation expiry in days. */
  invitationExpiryDefaultDays: number;
  /** Maximum invitation expiry in days. */
  invitationExpiryMaxDays: number;
  /** Maximum campaign content title length in characters. */
  maxContentTitleLength: number;
  /** Maximum campaign content body length in characters (plain text only). */
  maxContentBodyLength: number;
  /** Maximum tags per campaign content item. */
  maxContentTags: number;
  /** Maximum length of a single campaign content tag in characters. */
  maxContentTagLength: number;
  /** Maximum grants per campaign content item. */
  maxContentGrants: number;
  /** Maximum campaign export payload size in UTF-8 bytes. */
  exportMaxBytes: number;
  /** Maximum projected records per campaign export. */
  exportMaxRecords: number;
};

export const DEFAULT_CAMPAIGN_LIMITS: CampaignLimits = {
  pageDefault: 25,
  pageMax: 100,
  maxMembers: 100,
  maxAttachedCharacters: 200,
  maxTitleLength: 200,
  maxDescriptionLength: 10_000,
  invitationExpiryDefaultDays: 7,
  invitationExpiryMaxDays: 30,
  maxContentTitleLength: 200,
  maxContentBodyLength: 100_000,
  maxContentTags: 20,
  maxContentTagLength: 50,
  maxContentGrants: 100,
  exportMaxBytes: 10 * 1024 * 1024,
  exportMaxRecords: 10_000,
};

function parseLimit(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw.length === 0) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

export function loadCampaignLimits(env: NodeJS.ProcessEnv = process.env): CampaignLimits {
  const limits: CampaignLimits = {
    pageDefault: parseLimit(env, "CAMPAIGN_PAGE_DEFAULT", DEFAULT_CAMPAIGN_LIMITS.pageDefault),
    pageMax: parseLimit(env, "CAMPAIGN_PAGE_MAX", DEFAULT_CAMPAIGN_LIMITS.pageMax),
    maxMembers: parseLimit(env, "CAMPAIGN_MAX_MEMBERS", DEFAULT_CAMPAIGN_LIMITS.maxMembers),
    maxAttachedCharacters: parseLimit(
      env,
      "CAMPAIGN_MAX_ATTACHED_CHARACTERS",
      DEFAULT_CAMPAIGN_LIMITS.maxAttachedCharacters,
    ),
    maxTitleLength: parseLimit(
      env,
      "CAMPAIGN_MAX_TITLE_LENGTH",
      DEFAULT_CAMPAIGN_LIMITS.maxTitleLength,
    ),
    maxDescriptionLength: parseLimit(
      env,
      "CAMPAIGN_MAX_DESCRIPTION_LENGTH",
      DEFAULT_CAMPAIGN_LIMITS.maxDescriptionLength,
    ),
    invitationExpiryDefaultDays: parseLimit(
      env,
      "CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS",
      DEFAULT_CAMPAIGN_LIMITS.invitationExpiryDefaultDays,
    ),
    invitationExpiryMaxDays: parseLimit(
      env,
      "CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS",
      DEFAULT_CAMPAIGN_LIMITS.invitationExpiryMaxDays,
    ),
    maxContentTitleLength: parseLimit(
      env,
      "CAMPAIGN_MAX_CONTENT_TITLE_LENGTH",
      DEFAULT_CAMPAIGN_LIMITS.maxContentTitleLength,
    ),
    maxContentBodyLength: parseLimit(
      env,
      "CAMPAIGN_MAX_CONTENT_BODY_LENGTH",
      DEFAULT_CAMPAIGN_LIMITS.maxContentBodyLength,
    ),
    maxContentTags: parseLimit(
      env,
      "CAMPAIGN_MAX_CONTENT_TAGS",
      DEFAULT_CAMPAIGN_LIMITS.maxContentTags,
    ),
    maxContentTagLength: parseLimit(
      env,
      "CAMPAIGN_MAX_CONTENT_TAG_LENGTH",
      DEFAULT_CAMPAIGN_LIMITS.maxContentTagLength,
    ),
    maxContentGrants: parseLimit(
      env,
      "CAMPAIGN_MAX_CONTENT_GRANTS",
      DEFAULT_CAMPAIGN_LIMITS.maxContentGrants,
    ),
    exportMaxBytes: parseLimit(
      env,
      "CAMPAIGN_EXPORT_MAX_BYTES",
      DEFAULT_CAMPAIGN_LIMITS.exportMaxBytes,
    ),
    exportMaxRecords: parseLimit(
      env,
      "CAMPAIGN_EXPORT_MAX_RECORDS",
      DEFAULT_CAMPAIGN_LIMITS.exportMaxRecords,
    ),
  };
  if (limits.pageDefault > limits.pageMax) {
    throw new Error("CAMPAIGN_PAGE_DEFAULT must not exceed CAMPAIGN_PAGE_MAX");
  }
  if (limits.invitationExpiryDefaultDays > limits.invitationExpiryMaxDays) {
    throw new Error(
      "CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS must not exceed CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS",
    );
  }
  return limits;
}

/**
 * Request-pool settings (issue #103). The three server-side timeouts are sent
 * as PostgreSQL session settings on every pooled connection; `0` leaves the
 * setting to the server or role default (no timeout unless configured there).
 * They never apply to `db:init` or the dedicated scene-event LISTEN connection,
 * which open their own clients.
 */
export type DatabasePoolSettings = {
  /** Maximum pooled connections per process (DATABASE_POOL_MAX). */
  max: number;
  /** Bound on waiting for a free or new connection (DATABASE_CONNECT_TIMEOUT_MS). */
  connectionTimeoutMs: number;
  /** PostgreSQL statement_timeout (DATABASE_STATEMENT_TIMEOUT_MS); 0 = not set. */
  statementTimeoutMs: number;
  /** PostgreSQL lock_timeout (DATABASE_LOCK_TIMEOUT_MS); 0 = not set. */
  lockTimeoutMs: number;
  /** PostgreSQL idle_in_transaction_session_timeout (DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS); 0 = not set. */
  idleInTransactionTimeoutMs: number;
};

export const DEFAULT_DATABASE_POOL_SETTINGS: DatabasePoolSettings = {
  max: 10,
  connectionTimeoutMs: 250,
  statementTimeoutMs: 30_000,
  lockTimeoutMs: 10_000,
  idleInTransactionTimeoutMs: 60_000,
};

// PostgreSQL millisecond settings are 32-bit integers.
const MAX_POSTGRES_TIMEOUT_MS = 2_147_483_647;

function parseBoundedInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
  hint = `an integer from ${min} through ${max}`,
): number {
  const raw = env[name];
  if (raw === undefined || raw.length === 0) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be ${hint}`);
  }
  return parsed;
}

export function loadDatabasePoolSettings(env: NodeJS.ProcessEnv = process.env): DatabasePoolSettings {
  const defaults = DEFAULT_DATABASE_POOL_SETTINGS;
  const timeout = (name: string, fallback: number) =>
    parseBoundedInteger(
      env,
      name,
      fallback,
      0,
      MAX_POSTGRES_TIMEOUT_MS,
      `0 (not set) or an integer from 1 through ${MAX_POSTGRES_TIMEOUT_MS}`,
    );
  return {
    max: parseBoundedInteger(env, "DATABASE_POOL_MAX", defaults.max, 1, 1000),
    connectionTimeoutMs: parseBoundedInteger(
      env,
      "DATABASE_CONNECT_TIMEOUT_MS",
      defaults.connectionTimeoutMs,
      1,
      60_000,
    ),
    statementTimeoutMs: timeout("DATABASE_STATEMENT_TIMEOUT_MS", defaults.statementTimeoutMs),
    lockTimeoutMs: timeout("DATABASE_LOCK_TIMEOUT_MS", defaults.lockTimeoutMs),
    idleInTransactionTimeoutMs: timeout(
      "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS",
      defaults.idleInTransactionTimeoutMs,
    ),
  };
}

/**
 * In-process cache of decoded published packages (issue #112). Sizes are the
 * packages' UTF-8 JSON length; decoded objects take a few times that in heap.
 * `maxEntries` 0 disables caching.
 */
export type PackageCacheSettings = {
  /** Cached packages and compositions (SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES). */
  maxEntries: number;
  /** Total approximate JSON bytes (SWEETROLL_PACKAGE_CACHE_MAX_BYTES). */
  maxBytes: number;
};

/** Room for six packages at the 5 MiB package limit, or many ordinary ones. */
export const DEFAULT_PACKAGE_CACHE_SETTINGS: PackageCacheSettings = Object.freeze({
  maxEntries: 256,
  maxBytes: 32 * 1024 * 1024,
});

export function loadPackageCacheSettings(env: NodeJS.ProcessEnv = process.env): PackageCacheSettings {
  const defaults = DEFAULT_PACKAGE_CACHE_SETTINGS;
  return {
    maxEntries: parseBoundedInteger(env, "SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES", defaults.maxEntries, 0, 100_000),
    maxBytes: parseBoundedInteger(env, "SWEETROLL_PACKAGE_CACHE_MAX_BYTES", defaults.maxBytes, 0, Number.MAX_SAFE_INTEGER),
  };
}

export type AppConfig = {
  physicalDiceEnabled: boolean;
  allowedOrigins: string[];
  authoritativeRollSecret: string;
  cookieSecure: boolean;
  databaseUrl: string;
  /** Request-pool size and timeouts (DATABASE_POOL_MAX and DATABASE_*_TIMEOUT_MS). */
  databasePool: DatabasePoolSettings;
  /** Published-package cache limits (SWEETROLL_PACKAGE_CACHE_MAX_*). */
  packageCache: PackageCacheSettings;
  host: string;
  logLevel: LogLevel;
  metricsToken?: string;
  trustedProxyCidrs?: string[];
  nodeEnv: NodeEnv;
  port: number;
  /** Expired-row prune interval (SWEETROLL_PRUNE_INTERVAL_MS); 0 disables pruning. */
  pruneIntervalMs: number;
  sessionCookieName: string;
  sessionTtlDays: number;
};

/** Default expired-row prune interval: one hour. */
export const DEFAULT_PRUNE_INTERVAL_MS = 60 * 60 * 1000;
// setTimeout() delays above 2^31-1 ms overflow and fire immediately.
const MAX_TIMER_DELAY_MS = 2_147_483_647;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error("DATABASE_URL is required");
  }
  const databasePool = loadDatabasePoolSettings(env);
  const packageCache = loadPackageCacheSettings(env);

  const port = Number(env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer from 1 through 65535");
  }

  const logLevel = env.LOG_LEVEL ?? "info";
  if (!LOG_LEVELS.some((candidate) => candidate === logLevel)) {
    throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
  }

  const sessionTtlDays = Number(env.SESSION_TTL_DAYS ?? "30");
  if (!Number.isInteger(sessionTtlDays) || sessionTtlDays < 1 || sessionTtlDays > 365) {
    throw new Error("SESSION_TTL_DAYS must be an integer from 1 through 365");
  }

  const pruneIntervalRaw = env.SWEETROLL_PRUNE_INTERVAL_MS;
  const pruneIntervalMs =
    pruneIntervalRaw === undefined || pruneIntervalRaw.length === 0
      ? DEFAULT_PRUNE_INTERVAL_MS
      : Number(pruneIntervalRaw);
  if (
    !Number.isInteger(pruneIntervalMs) ||
    (pruneIntervalMs !== 0 && (pruneIntervalMs < 1000 || pruneIntervalMs > MAX_TIMER_DELAY_MS))
  ) {
    throw new Error(
      `SWEETROLL_PRUNE_INTERVAL_MS must be 0 (disabled) or an integer from 1000 through ${MAX_TIMER_DELAY_MS}`,
    );
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  const nodeEnvRaw = env.NODE_ENV ?? "development";
  if (nodeEnvRaw !== "development" && nodeEnvRaw !== "production" && nodeEnvRaw !== "test") {
    throw new Error("NODE_ENV must be development, production, or test");
  }

  const physicalDice = env.SWEETROLL_PHYSICAL_DICE ?? "false";
  if (physicalDice !== "true" && physicalDice !== "false") {
    throw new Error("SWEETROLL_PHYSICAL_DICE must be true or false");
  }

  const cookieSecureSetting = env.COOKIE_SECURE;
  if (cookieSecureSetting !== undefined && cookieSecureSetting !== "true" && cookieSecureSetting !== "false") {
    throw new Error("COOKIE_SECURE must be true or false");
  }
  const cookieSecure = cookieSecureSetting === undefined ? nodeEnvRaw === "production" : cookieSecureSetting === "true";
  const metricsToken = env.METRICS_TOKEN;
  if (metricsToken && !/^[^\s,]+$/.test(metricsToken)) {
    throw new Error("METRICS_TOKEN must be a single bearer token");
  }
  const trustedProxyCidrs = (env.TRUSTED_PROXY_CIDRS ?? "").split(",").map((value) => value.trim()).filter(Boolean);

  const authoritativeRollSecret = env.AUTHORITATIVE_ROLL_SECRET ?? "";
  if (nodeEnvRaw !== "test" && authoritativeRollSecret.length === 0) {
    throw new Error("AUTHORITATIVE_ROLL_SECRET is required outside tests");
  }
  if (nodeEnvRaw !== "test" && Buffer.byteLength(authoritativeRollSecret, "utf8") < 32) {
    throw new Error("AUTHORITATIVE_ROLL_SECRET must be at least 32 UTF-8 bytes");
  }

  return {
    physicalDiceEnabled: physicalDice === "true",
    allowedOrigins,
    authoritativeRollSecret,
    cookieSecure,
    databaseUrl,
    databasePool,
    packageCache,
    host: env.HOST ?? "0.0.0.0",
    logLevel: logLevel as LogLevel,
    ...(metricsToken ? { metricsToken } : {}),
    ...(trustedProxyCidrs.length > 0 ? { trustedProxyCidrs } : {}),
    nodeEnv: nodeEnvRaw,
    port,
    pruneIntervalMs,
    sessionCookieName: env.SESSION_COOKIE_NAME ?? "session",
    sessionTtlDays,
  };
}
