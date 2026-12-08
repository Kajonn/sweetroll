import { describe, expect, it } from "vitest";

import {
  DEFAULT_CAMPAIGN_LIMITS,
  DEFAULT_DATABASE_POOL_SETTINGS,
  loadCampaignLimits,
  loadConfig,
  loadDatabasePoolSettings,
  loadPackageCacheSettings,
  DEFAULT_PACKAGE_CACHE_SETTINGS,
} from "./config.js";

describe("loadConfig", () => {
  it("loads explicit settings", () => {
    expect(
      loadConfig({
        ALLOWED_ORIGINS: "https://app.example.com, https://preview.example.com",
        COOKIE_SECURE: "true",
        AUTHORITATIVE_ROLL_SECRET: "0123456789abcdef0123456789abcdef",
        DATABASE_URL: "postgres://sweetroll:secret@db:5432/sweetroll",
        DATABASE_POOL_MAX: "20",
        DATABASE_CONNECT_TIMEOUT_MS: "500",
        DATABASE_STATEMENT_TIMEOUT_MS: "15000",
        DATABASE_LOCK_TIMEOUT_MS: "5000",
        DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "0",
        HOST: "127.0.0.1",
        LOG_LEVEL: "debug",
        NODE_ENV: "production",
        PORT: "4100",
        SESSION_COOKIE_NAME: "sid",
        SESSION_TTL_DAYS: "7",
        SWEETROLL_PHYSICAL_DICE: "true",
        SWEETROLL_PRUNE_INTERVAL_MS: "600000",
      }),
    ).toEqual({
      allowedOrigins: ["https://app.example.com", "https://preview.example.com"],
      cookieSecure: true,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
      databaseUrl: "postgres://sweetroll:secret@db:5432/sweetroll",
      databasePool: {
        max: 20,
        connectionTimeoutMs: 500,
        statementTimeoutMs: 15_000,
        lockTimeoutMs: 5_000,
        idleInTransactionTimeoutMs: 0,
      },
      packageCache: { maxEntries: 256, maxBytes: 32 * 1024 * 1024 },
      host: "127.0.0.1",
      logLevel: "debug",
      nodeEnv: "production",
      physicalDiceEnabled: true,
      port: 4100,
      pruneIntervalMs: 600_000,
      sessionCookieName: "sid",
      sessionTtlDays: 7,
    });
  });

  it("uses safe process defaults", () => {
    expect(loadConfig({
      AUTHORITATIVE_ROLL_SECRET: "0123456789abcdef0123456789abcdef",
      DATABASE_URL: "postgres://localhost/sweetroll",
    })).toEqual({
      allowedOrigins: [],
      cookieSecure: false,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
      databaseUrl: "postgres://localhost/sweetroll",
      databasePool: {
        max: 10,
        connectionTimeoutMs: 250,
        statementTimeoutMs: 30_000,
        lockTimeoutMs: 10_000,
        idleInTransactionTimeoutMs: 60_000,
      },
      packageCache: { maxEntries: 256, maxBytes: 32 * 1024 * 1024 },
      host: "0.0.0.0",
      logLevel: "info",
      nodeEnv: "development",
      physicalDiceEnabled: false,
      port: 3000,
      pruneIntervalMs: 3_600_000,
      sessionCookieName: "session",
      sessionTtlDays: 30,
    });
  });

  it("accepts an explicit physical dice opt-out and rejects invalid settings", () => {
    const env = { DATABASE_URL: "postgres://localhost/sweetroll", NODE_ENV: "test" };
    expect(loadConfig({ ...env, SWEETROLL_PHYSICAL_DICE: "false" }).physicalDiceEnabled).toBe(false);
    expect(() => loadConfig({ ...env, SWEETROLL_PHYSICAL_DICE: "enabled" })).toThrow(/SWEETROLL_PHYSICAL_DICE/);
  });

  it("parses the expired-row prune interval, where 0 disables pruning", () => {
    const env = {
      DATABASE_URL: "postgres://localhost/sweetroll",
      AUTHORITATIVE_ROLL_SECRET: "0123456789abcdef0123456789abcdef",
    };
    expect(loadConfig({ ...env, SWEETROLL_PRUNE_INTERVAL_MS: "0" }).pruneIntervalMs).toBe(0);
    expect(loadConfig({ ...env, SWEETROLL_PRUNE_INTERVAL_MS: "" }).pruneIntervalMs).toBe(3_600_000);
    for (const invalid of ["-1", "999", "1.5", "hourly", "2147483648"]) {
      expect(() => loadConfig({ ...env, SWEETROLL_PRUNE_INTERVAL_MS: invalid })).toThrow(/SWEETROLL_PRUNE_INTERVAL_MS/);
    }
  });

  it("defaults production cookies to Secure while allowing explicit local opt-out", () => {
    const env = {
      DATABASE_URL: "postgres://localhost/sweetroll",
      AUTHORITATIVE_ROLL_SECRET: "0123456789abcdef0123456789abcdef",
      NODE_ENV: "production",
    };
    expect(loadConfig(env).cookieSecure).toBe(true);
    expect(loadConfig({ ...env, COOKIE_SECURE: "false" }).cookieSecure).toBe(false);
  });

  it("allows tests to omit the authoritative roll secret", () => {
    expect(loadConfig({ DATABASE_URL: "postgres://localhost/sweetroll", NODE_ENV: "test" }))
      .toMatchObject({ authoritativeRollSecret: "", nodeEnv: "test" });
  });

  it.each([
    [{}, "DATABASE_URL is required"],
    [{ DATABASE_URL: "postgres://localhost/db", PORT: "0" }, "PORT must be an integer from 1 through 65535"],
    [{ DATABASE_URL: "postgres://localhost/db", PORT: "3.5" }, "PORT must be an integer from 1 through 65535"],
    [{ DATABASE_URL: "postgres://localhost/db", LOG_LEVEL: "verbose" }, "LOG_LEVEL must be one of fatal, error, warn, info, debug, trace, silent"],
    [{ DATABASE_URL: "postgres://localhost/db", SESSION_TTL_DAYS: "0" }, "SESSION_TTL_DAYS must be an integer from 1 through 365"],
    [{ DATABASE_URL: "postgres://localhost/db", NODE_ENV: "staging" }, "NODE_ENV must be development, production, or test"],
    [{ DATABASE_URL: "postgres://localhost/db" }, "AUTHORITATIVE_ROLL_SECRET is required outside tests"],
    [{ DATABASE_URL: "postgres://localhost/db", AUTHORITATIVE_ROLL_SECRET: "short" }, "AUTHORITATIVE_ROLL_SECRET must be at least 32 UTF-8 bytes"],
    [{ DATABASE_URL: "postgres://localhost/db", NODE_ENV: "test", DATABASE_POOL_MAX: "0" }, "DATABASE_POOL_MAX must be an integer from 1 through 1000"],
  ])("rejects invalid environment %#", (env, message) => {
    expect(() => loadConfig(env)).toThrow(message);
  });
});

describe("loadDatabasePoolSettings", () => {
  it("keeps the pool bounds and adds conservative server-side timeouts by default", () => {
    expect(loadDatabasePoolSettings({})).toEqual({
      max: 10,
      connectionTimeoutMs: 250,
      statementTimeoutMs: 30_000,
      lockTimeoutMs: 10_000,
      idleInTransactionTimeoutMs: 60_000,
    });
    expect(loadDatabasePoolSettings({})).toEqual(DEFAULT_DATABASE_POOL_SETTINGS);
    expect(loadDatabasePoolSettings({ DATABASE_POOL_MAX: "", DATABASE_LOCK_TIMEOUT_MS: "" })).toEqual(
      DEFAULT_DATABASE_POOL_SETTINGS,
    );
  });

  it("accepts overrides, where 0 leaves a server-side timeout unset", () => {
    expect(
      loadDatabasePoolSettings({
        DATABASE_POOL_MAX: "1000",
        DATABASE_CONNECT_TIMEOUT_MS: "60000",
        DATABASE_STATEMENT_TIMEOUT_MS: "0",
        DATABASE_LOCK_TIMEOUT_MS: "0",
        DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "2147483647",
      }),
    ).toEqual({
      max: 1000,
      connectionTimeoutMs: 60_000,
      statementTimeoutMs: 0,
      lockTimeoutMs: 0,
      idleInTransactionTimeoutMs: 2_147_483_647,
    });
  });

  it.each([
    ["DATABASE_POOL_MAX", "0", "DATABASE_POOL_MAX must be an integer from 1 through 1000"],
    ["DATABASE_POOL_MAX", "1001", "DATABASE_POOL_MAX must be an integer from 1 through 1000"],
    ["DATABASE_POOL_MAX", "ten", "DATABASE_POOL_MAX must be an integer from 1 through 1000"],
    // 0 would make pg wait for a connection forever.
    ["DATABASE_CONNECT_TIMEOUT_MS", "0", "DATABASE_CONNECT_TIMEOUT_MS must be an integer from 1 through 60000"],
    ["DATABASE_CONNECT_TIMEOUT_MS", "60001", "DATABASE_CONNECT_TIMEOUT_MS must be an integer from 1 through 60000"],
    ["DATABASE_STATEMENT_TIMEOUT_MS", "-1", "DATABASE_STATEMENT_TIMEOUT_MS must be 0 (not set) or an integer from 1 through 2147483647"],
    ["DATABASE_STATEMENT_TIMEOUT_MS", "30s", "DATABASE_STATEMENT_TIMEOUT_MS must be 0 (not set) or an integer from 1 through 2147483647"],
    ["DATABASE_LOCK_TIMEOUT_MS", "1.5", "DATABASE_LOCK_TIMEOUT_MS must be 0 (not set) or an integer from 1 through 2147483647"],
    ["DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS", "2147483648", "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS must be 0 (not set) or an integer from 1 through 2147483647"],
  ])("rejects %s=%s", (name, value, message) => {
    expect(() => loadDatabasePoolSettings({ [name]: value })).toThrow(message);
  });
});

describe("loadCampaignLimits", () => {
  it("returns the supported defaults", () => {
    expect(loadCampaignLimits({})).toEqual({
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
    });
    expect(loadCampaignLimits({})).toEqual(DEFAULT_CAMPAIGN_LIMITS);
  });

  it("accepts explicit overrides", () => {
    expect(
      loadCampaignLimits({
        CAMPAIGN_PAGE_DEFAULT: "10",
        CAMPAIGN_PAGE_MAX: "50",
        CAMPAIGN_MAX_MEMBERS: "20",
        CAMPAIGN_MAX_ATTACHED_CHARACTERS: "40",
        CAMPAIGN_MAX_TITLE_LENGTH: "120",
        CAMPAIGN_MAX_DESCRIPTION_LENGTH: "5000",
        CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS: "3",
        CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS: "14",
        CAMPAIGN_MAX_CONTENT_TITLE_LENGTH: "120",
        CAMPAIGN_MAX_CONTENT_BODY_LENGTH: "5000",
        CAMPAIGN_MAX_CONTENT_TAGS: "10",
        CAMPAIGN_MAX_CONTENT_TAG_LENGTH: "30",
        CAMPAIGN_MAX_CONTENT_GRANTS: "25",
        CAMPAIGN_EXPORT_MAX_BYTES: "65536",
        CAMPAIGN_EXPORT_MAX_RECORDS: "500",
      }),
    ).toEqual({
      pageDefault: 10,
      pageMax: 50,
      maxMembers: 20,
      maxAttachedCharacters: 40,
      maxTitleLength: 120,
      maxDescriptionLength: 5000,
      invitationExpiryDefaultDays: 3,
      invitationExpiryMaxDays: 14,
      maxContentTitleLength: 120,
      maxContentBodyLength: 5000,
      maxContentTags: 10,
      maxContentTagLength: 30,
      maxContentGrants: 25,
      exportMaxBytes: 65536,
      exportMaxRecords: 500,
    });
  });

  it.each([
    [{ CAMPAIGN_PAGE_DEFAULT: "0" }, "CAMPAIGN_PAGE_DEFAULT must be a positive integer"],
    [{ CAMPAIGN_PAGE_MAX: "many" }, "CAMPAIGN_PAGE_MAX must be a positive integer"],
    [{ CAMPAIGN_MAX_MEMBERS: "-3" }, "CAMPAIGN_MAX_MEMBERS must be a positive integer"],
    [
      { CAMPAIGN_PAGE_DEFAULT: "50", CAMPAIGN_PAGE_MAX: "10" },
      "CAMPAIGN_PAGE_DEFAULT must not exceed CAMPAIGN_PAGE_MAX",
    ],
    [
      { CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS: "0" },
      "CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS must be a positive integer",
    ],
    [
      { CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS: "many" },
      "CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS must be a positive integer",
    ],
    [
      { CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS: "30", CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS: "7" },
      "CAMPAIGN_INVITATION_EXPIRY_DEFAULT_DAYS must not exceed CAMPAIGN_INVITATION_EXPIRY_MAX_DAYS",
    ],
    [
      { CAMPAIGN_MAX_CONTENT_GRANTS: "0" },
      "CAMPAIGN_MAX_CONTENT_GRANTS must be a positive integer",
    ],
    [
      { CAMPAIGN_EXPORT_MAX_BYTES: "huge" },
      "CAMPAIGN_EXPORT_MAX_BYTES must be a positive integer",
    ],
    [
      { CAMPAIGN_EXPORT_MAX_RECORDS: "-1" },
      "CAMPAIGN_EXPORT_MAX_RECORDS must be a positive integer",
    ],
  ])("rejects invalid limits %#", (env, message) => {
    expect(() => loadCampaignLimits(env)).toThrow(message);
  });
});

describe("loadPackageCacheSettings", () => {
  it("defaults to 256 entries and 32 MiB", () => {
    expect(loadPackageCacheSettings({})).toEqual({ maxEntries: 256, maxBytes: 32 * 1024 * 1024 });
    expect(loadPackageCacheSettings({ SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES: "" })).toEqual(DEFAULT_PACKAGE_CACHE_SETTINGS);
  });

  it("reads both limits and allows 0 to disable caching", () => {
    expect(loadPackageCacheSettings({
      SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES: "0", SWEETROLL_PACKAGE_CACHE_MAX_BYTES: "134217728",
    })).toEqual({ maxEntries: 0, maxBytes: 134_217_728 });
  });

  it.each([
    ["SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES", "-1", "SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES must be an integer from 0 through 100000"],
    ["SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES", "100001", "SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES must be an integer from 0 through 100000"],
    ["SWEETROLL_PACKAGE_CACHE_MAX_BYTES", "1.5", "SWEETROLL_PACKAGE_CACHE_MAX_BYTES must be an integer from 0 through 9007199254740991"],
  ])("rejects %s=%s", (name, value, message) => {
    expect(() => loadPackageCacheSettings({ [name]: value })).toThrow(message);
  });

  it("is part of the application config", () => {
    expect(loadConfig({ DATABASE_URL: "postgres://localhost/db", NODE_ENV: "test", SWEETROLL_PACKAGE_CACHE_MAX_BYTES: "1048576" }).packageCache)
      .toEqual({ maxEntries: 256, maxBytes: 1_048_576 });
  });
});
