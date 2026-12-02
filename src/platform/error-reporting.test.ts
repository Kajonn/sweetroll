import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import type { Pool } from "pg";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";

import { createCampaignsModule } from "../campaigns/index.js";
import type { CampaignPlacement } from "../characters/campaignPlacement.js";
import { createCharactersModule } from "../characters/index.js";
import { createTestOidcClient } from "../identity/adapters/test.js";
import { createIdentityModule } from "../identity/index.js";
import { createSystemAuthoringModule } from "../systems/authoring.js";
import { createExtensionAuthoringModule } from "../systems/extensions.js";
import type { SystemPersistenceRepository } from "../systems/implementation/persistence/index.js";
import type { SystemRuntime } from "../systems/runtime.js";
import { loadCampaignLimits } from "./config.js";
import {
  createErrorReporter,
  isDatabaseUnavailable,
  moduleFailures,
  unexpectedFailure,
  type ErrorReporter,
} from "./error-reporting.js";
import { serializeError } from "./logging.js";

const ctx = { actorId: randomUUID(), requestId: randomUUID() };

function withCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

/** A pool whose every query and checkout fails with `failure`. */
function failingPool(failure: Error): Pool {
  const fail = async () => {
    throw failure;
  };
  return { query: fail, connect: fail } as unknown as Pool;
}

function failingRepo(failure: Error): SystemPersistenceRepository {
  return new Proxy({}, {
    get: () => async () => {
      throw failure;
    },
  }) as SystemPersistenceRepository;
}

describe("isDatabaseUnavailable", () => {
  it.each([
    ["pool acquire timeout", new Error("timeout exceeded when trying to connect")],
    ["terminated connection", new Error("Connection terminated unexpectedly")],
    ["connect timeout", new Error("Connection terminated due to connection timeout", { cause: new Error("timeout expired") })],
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
    ["aggregate", Object.assign(new AggregateError([withCode("refused", "ECONNREFUSED")], "all failed"))],
  ])("classifies a %s as unavailable", (_name, error) => {
    expect(isDatabaseUnavailable(error)).toBe(true);
    expect(unexpectedFailure(error)).toEqual({
      code: "temporarily_unavailable",
      message: "A temporary infrastructure failure occurred.",
    });
  });

  it.each([
    ["unique violation", withCode("duplicate key value", "23505")],
    ["file error", withCode("no such file", "ENOENT")],
    ["programmer error", new TypeError("Cannot read properties of undefined")],
    ["non-error value", "boom"],
  ])("keeps a %s internal", (_name, error) => {
    expect(isDatabaseUnavailable(error)).toBe(false);
    expect(unexpectedFailure(error, "Custom.")).toEqual({ code: "internal", message: "Custom." });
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
      "module operation failed",
    );
    expect(logger.error).toHaveBeenNthCalledWith(2, { err: error, operation: "identity.signOut" }, "module operation failed");
  });

  it("builds catch-site handlers that report and sanitize", () => {
    const report = vi.fn<ErrorReporter>();
    const unexpected = moduleFailures(report, "campaigns");
    const failure = new Error("timeout exceeded when trying to connect");
    expect(unexpected("open", failure, ctx)).toEqual({
      ok: false,
      error: { code: "temporarily_unavailable", message: "A temporary infrastructure failure occurred." },
    });
    expect(report).toHaveBeenCalledWith(failure, { operation: "campaigns.open", requestId: ctx.requestId });
    expect(moduleFailures(undefined, "campaigns")("open", new Error("bug"))).toEqual({
      ok: false,
      error: { code: "internal", message: "An internal error occurred." },
    });
  });

  it("serializes errors through an allow-list", () => {
    const error = Object.assign(new Error("duplicate key value violates unique constraint"), {
      code: "23505",
      constraint: "users_email_key",
      detail: "Key (email)=(ada@example.com) already exists.",
      where: "SQL statement \"INSERT INTO users ...\"",
      internalQuery: "SELECT secret",
    });
    const lines: string[] = [];
    const logger = pino(
      { serializers: { err: serializeError } },
      new Writable({ write(chunk, _encoding, done) { lines.push(String(chunk)); done(); } }),
    );
    logger.error({ err: error, operation: "identity.completeSignIn" }, "module operation failed");
    const logged = JSON.parse(lines[0]!) as { err: Record<string, unknown> };
    expect(Object.keys(logged.err).sort()).toEqual(["code", "constraint", "message", "stack", "type"]);
    expect(logged.err).toMatchObject({ type: "Error", code: "23505", constraint: "users_email_key" });
    expect(lines[0]).not.toContain("ada@example.com");
    expect(lines[0]).not.toContain("SELECT secret");
    expect(serializeError({ token: "secret" })).toEqual({ type: "object" });
    expect(serializeError("secret")).toEqual({ type: "string" });
  });
});

describe("module failure reporting", () => {
  const runtime = {} as SystemRuntime;
  const unused = async () => ({ ok: false as const, error: { code: "not_found" as const, message: "unused" } });

  it("reports a Characters command exception with the request ID", async () => {
    const reportError = vi.fn<ErrorReporter>();
    const failure = new TypeError("programmer error");
    const characters = createCharactersModule({
      pool: failingPool(failure), runtime, authorizeVersionUse: unused, listAuthorizedVersions: unused, reportError,
    });
    const result = await characters.list(ctx, { limit: 10, cursor: null });
    expect(result).toEqual({ ok: false, error: { code: "internal", message: "An internal error occurred." } });
    expect(reportError).toHaveBeenCalledWith(failure, { operation: "characters.list", requestId: ctx.requestId });
  });

  it("reports a package-load failure in a Characters read with the request ID", async () => {
    // Issue #100 review: the module's own package loader turned this into
    // `internal` without reporting it.
    const reportError = vi.fn<ErrorReporter>();
    const timeout = withCode("canceling statement due to statement timeout", "57014");
    const versionId = randomUUID();
    const characters = createCharactersModule({
      pool: failingPool(timeout), runtime, listAuthorizedVersions: unused, reportError,
      authorizeVersionUse: async () => ({ ok: true, value: { versionId } }) as never,
    });
    const result = await characters.readReferenceData(ctx, { versionId });
    expect(result).toEqual({
      ok: false,
      error: { code: "temporarily_unavailable", message: "A temporary infrastructure failure occurred." },
    });
    expect(reportError).toHaveBeenCalledWith(timeout, { operation: "characters.readReferenceData", requestId: ctx.requestId });
  });

  it("maps a lost Campaigns database connection to temporarily_unavailable", async () => {
    const reportError = vi.fn<ErrorReporter>();
    const failure = new Error("timeout exceeded when trying to connect");
    const campaigns = createCampaignsModule({
      pool: failingPool(failure), limits: loadCampaignLimits({}), charactersPlacement: {} as CampaignPlacement, reportError,
    });
    const opened = await campaigns.open(ctx, { campaignId: randomUUID() });
    expect(opened).toEqual({
      ok: false,
      error: { code: "temporarily_unavailable", message: "A temporary infrastructure failure occurred." },
    });
    expect(reportError).toHaveBeenCalledWith(failure, { operation: "campaigns.open", requestId: ctx.requestId });

    const content = await campaigns.listContent(ctx, { campaignId: randomUUID(), limit: 10, cursor: null });
    expect(content.ok).toBe(false);
    expect(reportError).toHaveBeenLastCalledWith(failure, { operation: "campaigns.listContent", requestId: ctx.requestId });
  });

  it("reports SystemAuthoring and ExtensionAuthoring exceptions with the request ID", async () => {
    const reportError = vi.fn<ErrorReporter>();
    const failure = new Error("unexpected");
    const pool = failingPool(failure);
    const authoring = createSystemAuthoringModule({ pool, repo: failingRepo(failure), reportError });
    expect(await authoring.open(ctx, randomUUID())).toEqual({
      ok: false, error: { code: "internal", message: "An internal error occurred." },
    });
    expect(reportError).toHaveBeenLastCalledWith(failure, { operation: "systems.open", requestId: ctx.requestId });

    const extensions = createExtensionAuthoringModule({ pool, repo: failingRepo(failure), reportError });
    expect((await extensions.open(ctx, randomUUID())).ok).toBe(false);
    expect(reportError).toHaveBeenLastCalledWith(failure, { operation: "extensions.reopen", requestId: ctx.requestId });
  });

  it("reports Identity storage failures and keeps them internal", async () => {
    const reportError = vi.fn<ErrorReporter>();
    const failure = withCode("terminating connection due to administrator command", "57P01");
    const identity = createIdentityModule({
      oidc: createTestOidcClient(new Map()), pool: failingPool(failure), sessionTtlMs: 60_000, reportError,
    });
    expect(await identity.getPreferences(ctx.actorId)).toEqual({
      ok: false, error: { code: "internal", message: "An internal error occurred." },
    });
    expect(reportError).toHaveBeenCalledWith(failure, { operation: "identity.getPreferences" });
    expect(await identity.resolveSession("token")).toEqual({ state: "unavailable" });
    expect(reportError).toHaveBeenLastCalledWith(failure, { operation: "identity.resolveSession" });
  });
});
