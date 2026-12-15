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
      metricsToken: undefined,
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
  ])("rejects %o", (override, message) => {
    expect(() => loadConfig({ ...required, ...override })).toThrow(ConfigError);
    expect(() => loadConfig({ ...required, ...override })).toThrow(message);
  });
});
