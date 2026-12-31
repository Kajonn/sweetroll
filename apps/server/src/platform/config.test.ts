import { describe, expect, it } from "vitest";

import { ConfigError, DEFAULT_POOL_SETTINGS, loadConfig } from "./config.ts";

const required = {
  DATABASE_URL: "postgres://localhost/sweetroll",
  AUTHORITATIVE_ROLL_SECRET: "0123456789abcdef0123456789abcdef",
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    expect(loadConfig(required)).toEqual({
      nodeEnv: "development",
      host: "0.0.0.0",
      port: 3000,
      logLevel: "info",
      databaseUrl: required.DATABASE_URL,
      pool: DEFAULT_POOL_SETTINGS,
      rollSecret: required.AUTHORITATIVE_ROLL_SECRET,
      trustedProxies: [],
      metricsToken: undefined,
      auth: {
        mode: "dev",
        sessionTtlDays: 30,
        cookieSecure: false,
        allowedOrigins: [],
        personalTokens: true,
      },
      images: { directory: "data/media", scanner: undefined },
      simulatedDice: false,
      pruneIntervalMs: 3_600_000,
    });
  });

  it("reads the image scanner, which production cannot do without", () => {
    const scanner = (env: Record<string, string>) => loadConfig({ ...required, ...env }).images.scanner;
    expect(scanner({ SWEETROLL_CLAMD_HOST: "clamd" })).toEqual({ host: "clamd", port: 3310 });
    expect(scanner({ SWEETROLL_CLAMD_HOST: "clamd", SWEETROLL_CLAMD_PORT: "4000" })).toEqual({
      host: "clamd",
      port: 4000,
    });
    expect(scanner({ SWEETROLL_IMAGE_SCANNING: "false" })).toBe("off");
    expect(() => scanner({ SWEETROLL_IMAGE_SCANNING: "false", NODE_ENV: "production" })).toThrow(
      /SWEETROLL_IMAGE_SCANNING/,
    );
  });

  it("locks development sign-in in production unless test auth is switched on", () => {
    expect(loadConfig({ ...required, NODE_ENV: "production" }).auth).toMatchObject({
      mode: "locked",
      cookieSecure: true,
      personalTokens: false,
    });
    expect(
      loadConfig({ ...required, NODE_ENV: "production", SWEETROLL_PERSONAL_TOKENS: "1" }).auth.personalTokens,
    ).toBe(true);
    expect(loadConfig({ ...required, NODE_ENV: "production", SWEETROLL_TEST_AUTH: "1" }).auth.mode).toBe(
      "test-auth",
    );
  });

  it("reads the proxies to trust", () => {
    const trusted = (value: string) => loadConfig({ ...required, TRUSTED_PROXY_CIDRS: value }).trustedProxies;
    expect(trusted(" 127.0.0.1, 10.0.0.0/8,::1 , fd00::/8")).toEqual([
      "127.0.0.1",
      "10.0.0.0/8",
      "::1",
      "fd00::/8",
    ]);
    for (const wrong of ["proxy", "10.0.0.0/33", "10.0.0.0/", "10.0.0.0/8/8", "::1/129", "0.0.0.0/-1"]) {
      expect(() => trusted(wrong), wrong).toThrow(ConfigError);
    }
  });

  it("reads allowed origins and cookie settings", () => {
    const config = loadConfig({
      ...required,
      ALLOWED_ORIGINS: "https://play.example.com, http://localhost:5173",
      COOKIE_SECURE: "true",
      SESSION_TTL_DAYS: "7",
    });
    expect(config.auth).toMatchObject({
      allowedOrigins: ["https://play.example.com", "http://localhost:5173"],
      cookieSecure: true,
      sessionTtlDays: 7,
    });
  });

  it("reads pool settings, allowing 0 to leave a timeout to the server", () => {
    const config = loadConfig({ ...required, DATABASE_POOL_MAX: "25", DATABASE_STATEMENT_TIMEOUT_MS: "0" });
    expect(config.pool).toMatchObject({ max: 25, statementTimeoutMs: 0 });
  });

  it.each([
    [{ DATABASE_URL: "" }, "DATABASE_URL is required"],
    [{ AUTHORITATIVE_ROLL_SECRET: "short" }, "AUTHORITATIVE_ROLL_SECRET must be at least 32 characters"],
    [{ PORT: "70000" }, "PORT must be an integer from 1 to 65535"],
    [{ DATABASE_POOL_MAX: "0" }, "DATABASE_POOL_MAX must be an integer from 1 to 1000"],
    [{ LOG_LEVEL: "loud" }, "LOG_LEVEL must be one of"],
    [{ NODE_ENV: "staging" }, "NODE_ENV must be one of"],
    [{ METRICS_TOKEN: "short" }, "METRICS_TOKEN must be at least 32 characters"],
    [{ ALLOWED_ORIGINS: "https://example.com/path" }, "ALLOWED_ORIGINS must list origins"],
    [{ ALLOWED_ORIGINS: "ftp://example.com" }, "ALLOWED_ORIGINS must list origins"],
    [{ COOKIE_SECURE: "yes" }, "COOKIE_SECURE must be true, false, 1 or 0"],
    [{ SESSION_TTL_DAYS: "0" }, "SESSION_TTL_DAYS must be an integer from 1 to 365"],
  ])("rejects %o", (override, message) => {
    expect(() => loadConfig({ ...required, ...override })).toThrow(ConfigError);
    expect(() => loadConfig({ ...required, ...override })).toThrow(message);
  });
});
