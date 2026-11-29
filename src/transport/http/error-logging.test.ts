import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";

import cookie from "@fastify/cookie";
import Fastify, { type FastifyPluginAsync, type FastifyPluginCallback } from "fastify";
import type { Pool } from "pg";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";

import { createCampaignsModule, type Campaigns } from "../../campaigns/index.js";
import type { CampaignPlacement } from "../../characters/campaignPlacement.js";
import { loadCampaignLimits } from "../../platform/config.js";
import type { ErrorReporter } from "../../platform/error-reporting.js";
import type { Characters } from "../../characters/index.js";
import type { AuthContext, Identity } from "../../identity/index.js";
import { serializeError } from "../../platform/logging.js";
import type { SystemAuthoring } from "../../systems/authoring.js";
import type { SystemRuntime } from "../../systems/runtime.js";
import { buildAuthHook } from "./auth-hook.js";
import { buildCampaignsRoutes } from "./campaigns.js";
import { buildCharactersRoutes } from "./characters.js";
import { buildIdentityRoutes } from "./identity.js";
import { buildPublicApi, publicApiPrefix } from "./public-api/index.js";
import { buildSystemsRoutes } from "./systems.js";

const actorId = randomUUID();
// Message text that must never be mistaken for a logged request body.
const failure = Object.assign(new Error("handler exploded"), { detail: "Key (email)=(ada@example.com)" });
const explode = async () => {
  throw failure;
};

const identity = {
  resolveSession: async (): Promise<AuthContext> => ({ state: "authenticated", actorId, sessionId: randomUUID() }),
  getPreferences: explode,
  getDisplayNames: explode,
  personalTokens: { resolve: async () => ({ actorId, scopes: ["systems:read"] }) },
} as unknown as Identity;

async function build(routes: FastifyPluginCallback | FastifyPluginAsync, prefix = "") {
  const lines: Array<Record<string, unknown>> = [];
  const logger = pino(
    { serializers: { err: serializeError } },
    new Writable({
      write(chunk, _encoding, done) {
        lines.push(JSON.parse(String(chunk)) as Record<string, unknown>);
        done();
      },
    }),
  );
  const app = Fastify({ genReqId: () => randomUUID(), loggerInstance: logger });
  await app.register(cookie);
  await app.register(buildAuthHook({ identity, cookieName: "session", secure: true }));
  await app.register(routes, { prefix });
  await app.ready();
  return { app, lines };
}

async function expectLoggedFailure(
  built: Awaited<ReturnType<typeof build>>,
  request: { url: string; headers: Record<string, string> },
) {
  try {
    const response = await built.app.inject({ method: "GET", ...request });
    expect(response.statusCode, response.body).toBe(500);
    const body = response.json() as { requestId: string; error: { code: string; message: string } };
    expect(body.error).toEqual({ code: "internal", message: "An internal error occurred." });
    const logged = built.lines.filter((line) => line.level === 50);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ requestId: body.requestId, err: { type: "Error", message: "handler exploded" } });
    expect(JSON.stringify(logged[0])).not.toContain("ada@example.com");
    expect(JSON.stringify(logged[0])).not.toContain("session=");
  } finally {
    await built.app.close();
  }
}

const browser = { headers: { cookie: "session=secret-session-token" } };

describe("HTTP 5xx logging", () => {
  it("logs a failed systems request with its request ID", async () => {
    const authoring = { list: explode } as unknown as SystemAuthoring;
    await expectLoggedFailure(await build(buildSystemsRoutes({ authoring })), { url: "/systems", ...browser });
  });

  it("logs a failed characters request with its request ID", async () => {
    const characters = { list: explode } as unknown as Characters;
    await expectLoggedFailure(await build(buildCharactersRoutes({ characters })), { url: "/characters", ...browser });
  });

  it("logs a failed campaigns request with its request ID", async () => {
    const campaigns = { list: explode } as unknown as Campaigns;
    const routes = buildCampaignsRoutes({
      campaigns, identity, characters: {} as Characters, runtime: {} as SystemRuntime,
    });
    await expectLoggedFailure(await build(routes), { url: "/campaigns", ...browser });
  });

  it("logs a failed identity request with its request ID", async () => {
    const routes = buildIdentityRoutes({ identity, cookieName: "session", secure: true });
    await expectLoggedFailure(await build(routes), { url: "/me/preferences", ...browser });
  });

  it("logs a failed public API request with its request ID", async () => {
    const pool = { query: async () => ({ rowCount: 1, rows: [{ window_at: new Date() }] }) } as unknown as Pool;
    const api = buildPublicApi({
      identity, pool, authoring: { list: explode } as unknown as SystemAuthoring,
      characters: {} as Characters, campaigns: {} as Campaigns, runtime: {} as SystemRuntime,
    });
    await expectLoggedFailure(await build(api, publicApiPrefix), {
      url: "/api/v1/systems", headers: { authorization: "Bearer test-token" },
    });
  });
});

describe("scene library pool failures", () => {
  // Issue #100 review: the listing checked a client out before its try, so a
  // pool timeout escaped the reporter and answered 500.
  it.each([
    ["scenes", "/scenes"],
    ["scene images", "/images"],
  ])("answers 503 and reports the request ID when the %s list cannot check out a connection", async (_name, suffix) => {
    const reportError = vi.fn<ErrorReporter>();
    const timeout = new Error("timeout exceeded when trying to connect");
    const pool = { connect: async () => { throw timeout; }, query: async () => { throw timeout; } } as unknown as Pool;
    const campaigns = createCampaignsModule({
      pool, limits: loadCampaignLimits({}), charactersPlacement: {} as CampaignPlacement, reportError,
    });
    const routes = buildCampaignsRoutes({ campaigns, identity, characters: {} as Characters, runtime: {} as SystemRuntime });
    const built = await build(routes);
    try {
      const response = await built.app.inject({ method: "GET", url: `/campaigns/${randomUUID()}${suffix}`, ...browser });
      expect(response.statusCode, response.body).toBe(503);
      const body = response.json() as { requestId: string; error: { code: string } };
      expect(body.error.code).toBe("temporarily_unavailable");
      expect(reportError).toHaveBeenCalledTimes(1);
      expect(reportError.mock.calls[0]?.[0]).toBe(timeout);
      expect(reportError.mock.calls[0]?.[1]).toMatchObject({ requestId: body.requestId });
    } finally {
      await built.app.close();
    }
  });
});
