import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it, vi } from "vitest";

import { createErrorReporter, isDatabaseUnavailable } from "./failures.ts";
import { serializeError } from "./logging.ts";

function withCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

describe("isDatabaseUnavailable", () => {
  it.each([
    ["pool acquire timeout", new Error("timeout exceeded when trying to connect")],
    ["terminated connection", new Error("Connection terminated unexpectedly")],
    [
      "connect timeout",
      new Error("Connection terminated due to connection timeout", { cause: new Error("timeout expired") }),
    ],
    ["connection failure", withCode("connection failure", "08006")],
    ["protocol class 08", withCode("connection does not exist", "08003")],
    ["admin shutdown", withCode("terminating connection due to administrator command", "57P01")],
    ["crash shutdown", withCode("terminating connection due to crash", "57P02")],
    ["cannot connect now", withCode("the database system is starting up", "57P03")],
    ["too many connections", withCode("sorry, too many clients already", "53300")],
    ["statement timeout", withCode("canceling statement due to statement timeout", "57014")],
    ["lock timeout", withCode("canceling statement due to lock timeout", "55P03")],
    ["refused socket", withCode("connect ECONNREFUSED 127.0.0.1:5432", "ECONNREFUSED")],
    ["unreachable host", withCode("connect EHOSTUNREACH 10.0.0.5:5432", "EHOSTUNREACH")],
    ["unreachable network", withCode("connect ENETUNREACH 10.0.0.5:5432", "ENETUNREACH")],
    ["wrapped cause", new Error("load failed", { cause: withCode("reset", "ECONNRESET") })],
    ["aggregate", new AggregateError([withCode("refused", "ECONNREFUSED")], "all failed")],
  ])("classifies a %s as unavailable", (_name, error) => {
    expect(isDatabaseUnavailable(error)).toBe(true);
  });

  it.each([
    ["unique violation", withCode("duplicate key value", "23505")],
    ["file error", withCode("no such file", "ENOENT")],
    ["programmer error", new TypeError("Cannot read properties of undefined")],
    ["non-error value", "boom"],
  ])("keeps a %s internal", (_name, error) => {
    expect(isDatabaseUnavailable(error)).toBe(false);
  });
});

describe("error reporting", () => {
  it("logs the error, operation and request ID only", () => {
    const logger = { error: vi.fn() };
    const error = new Error("boom");
    createErrorReporter(logger)(error, { operation: "characters.apply", requestId: "request-1" });
    createErrorReporter(logger)(error, { operation: "identity.signOut" });
    expect(logger.error).toHaveBeenNthCalledWith(
      1,
      { err: error, operation: "characters.apply", requestId: "request-1" },
      "operation failed",
    );
    expect(logger.error).toHaveBeenNthCalledWith(
      2,
      { err: error, operation: "identity.signOut" },
      "operation failed",
    );
  });

  it("serializes errors through an allow-list", () => {
    const error = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
      constraint: "users_email_key",
      detail: "Key (email)=(ada@example.com) already exists.",
      where: 'SQL statement "INSERT INTO users ..."',
      internalQuery: "SELECT secret",
    });
    const lines: string[] = [];
    const logger = pino(
      { serializers: { err: serializeError } },
      new Writable({
        write(chunk, _encoding, done) {
          lines.push(String(chunk));
          done();
        },
      }),
    );
    logger.error({ err: error }, "operation failed");
    const logged = JSON.parse(lines[0] ?? "{}") as { err: Record<string, unknown> };
    expect(Object.keys(logged.err).sort()).toEqual(["code", "constraint", "message", "stack", "type"]);
    expect(lines[0]).not.toContain("ada@example.com");
    expect(lines[0]).not.toContain("SELECT secret");
    expect(serializeError({ token: "secret" })).toEqual({ type: "object" });
    expect(serializeError("secret")).toEqual({ type: "string" });
  });
});
