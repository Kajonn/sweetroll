import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { type AddressInfo, connect } from "node:net";
import { Writable } from "node:stream";
import { apiRoutes } from "@sweetroll/contracts";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { serializeError } from "../platform/logging.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { buildApp, type QueryRunner } from "./app.ts";
import { HttpError } from "./errors.ts";

const METRICS_TOKEN = "m".repeat(32);

function capturedLogger() {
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
  return { lines, logger };
}

const readyDatabase: QueryRunner = { query: async () => ({ rows: [{ ready: true }] }) };

async function appWithFailingRoutes(database: QueryRunner = readyDatabase) {
  const { lines, logger } = capturedLogger();
  const app = await buildApp({
    logger,
    database,
    metricsToken: METRICS_TOKEN,
    registerApi(api) {
      api.get("/expected", async () => {
        throw new HttpError("conflict", "The character changed.", { revision: 4 });
      });
      api.get("/database-down", async () => {
        throw Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
      });
      api.get("/bug", async () => {
        throw new TypeError("secret detail from a programmer error");
      });
      api.post(
        "/echo",
        { schema: { body: { type: "object", required: ["name"] } } },
        async (request) => request.body,
      );
    },
  });
  return { app, lines };
}

describe("stopping", () => {
  async function listening(graceMs?: number) {
    let started = () => {};
    const waiting = new Promise<void>((resolve) => (started = resolve));
    let finish = () => {};
    const app = await buildApp({
      logger: capturedLogger().logger,
      database: readyDatabase,
      ...(graceMs !== undefined && { graceMs }),
      registerApi(api) {
        api.get("/slow", async () => {
          started();
          await new Promise<void>((resolve) => (finish = resolve));
          return { done: true };
        });
      },
    });
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as AddressInfo;
    return { app, port, waiting, finish: () => finish() };
  }

  it("does not wait for a connection that nobody used", async () => {
    const { app, port } = await listening();
    const socket = connect(port, "127.0.0.1");
    await once(app.server, "connection");

    const closed = once(socket, "close");
    await app.close();
    await closed;
  });

  it("finishes what it is answering", async () => {
    const { app, port, waiting, finish } = await listening();
    const answer = fetch(`http://127.0.0.1:${port}/api/slow`);
    await waiting;
    const closed = app.close();
    finish();

    expect(await (await answer).json()).toEqual({ done: true });
    await closed;
  });

  it("does not wait for ever", async () => {
    const { app, port, waiting } = await listening(20);
    const answer = fetch(`http://127.0.0.1:${port}/api/slow`).catch(() => "cut off");
    await waiting;
    await app.close();

    expect(await answer).toBe("cut off");
  });
});

describe("the client's address", () => {
  const from = (address: string) => ({ url: "/api/address", headers: { "x-forwarded-for": address } });

  async function appBehind(trustedProxies: readonly string[]) {
    const { lines, logger } = capturedLogger();
    const app = await buildApp({
      logger,
      database: readyDatabase,
      trustedProxies,
      registerApi(api) {
        api.get("/address", async (request) => ({ address: request.ip }));
      },
    });
    return { app, warnings: () => lines.filter((line) => line.includes("TRUSTED_PROXY_CIDRS")) };
  }

  it("is what a trusted proxy says", async () => {
    const { app, warnings } = await appBehind(["127.0.0.0/8"]);
    expect((await app.inject(from("203.0.113.9"))).json()).toEqual({ address: "203.0.113.9" });
    expect(warnings()).toEqual([]);
  });

  it("is that of the connection when the header comes from anyone else, with one warning", async () => {
    const { app, warnings } = await appBehind([]);
    for (const address of ["203.0.113.9", "203.0.113.10"]) {
      expect((await app.inject(from(address))).json()).toEqual({ address: "127.0.0.1" });
    }
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).not.toContain("203.0.113");
  });
});

describe("HTTP app", () => {
  it("answers liveness with a generated request ID, ignoring a client one", async () => {
    const { app } = await appWithFailingRoutes();
    const response = await app.inject({ url: "/health/live", headers: { "x-request-id": "client-chosen" } });
    expect(response.statusCode).toBe(200);
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("mounts feature routes under /api and maps expected errors to the envelope", async () => {
    const { app } = await appWithFailingRoutes();
    const response = await app.inject({ url: "/api/expected" });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({
      error: { code: "conflict", message: "The character changed.", details: { revision: 4 } },
      requestId: response.headers["x-request-id"],
    });
  });

  it("answers 503 with Retry-After when the database is unreachable", async () => {
    const { app } = await appWithFailingRoutes();
    const response = await app.inject({ url: "/api/database-down" });
    expect(response.statusCode).toBe(503);
    expect(response.headers["retry-after"]).toBe("5");
    expect(response.json().error.code).toBe("temporarily_unavailable");
  });

  it("logs an unexpected failure with its request ID and hides the details from the client", async () => {
    const { app, lines } = await appWithFailingRoutes();
    const response = await app.inject({ url: "/api/bug" });
    expect(response.statusCode).toBe(500);
    expect(response.json().error).toEqual({ code: "internal", message: "An internal error occurred." });
    const logged = lines.map((line) => JSON.parse(line)).find((entry) => entry.msg === "request failed");
    expect(logged).toMatchObject({ reqId: response.headers["x-request-id"], err: { type: "TypeError" } });
    expect(response.body).not.toContain("secret detail");
  });

  it("maps validation failures, unknown routes and large bodies", async () => {
    const { app } = await appWithFailingRoutes();
    const invalid = await app.inject({ method: "POST", url: "/api/echo", payload: {} });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error.code).toBe("bad_request");
    expect((await app.inject({ url: "/api/missing" })).json().error.code).toBe("not_found");
    const large = await app.inject({
      method: "POST",
      url: "/api/echo",
      payload: { name: "x".repeat(1024 * 1024) },
    });
    expect(large.statusCode).toBe(413);
    expect(large.json().error.code).toBe("too_large");
  });

  it("serves metrics only with the metrics token", async () => {
    const { app } = await appWithFailingRoutes();
    expect((await app.inject({ url: "/metrics" })).statusCode).toBe(401);
    const allowed = await app.inject({
      url: "/metrics",
      headers: { authorization: `Bearer ${METRICS_TOKEN}` },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.body).toContain("sweetroll_http_requests_total");
  });

  it("has every metric and route that an alert names", async () => {
    const { app } = await appWithFailingRoutes();
    await app.inject({ url: "/health/live" });
    const headers = { authorization: `Bearer ${METRICS_TOKEN}` };
    const { body } = await app.inject({ url: "/metrics", headers });
    const alerts = await readFile(new URL("../../../../ops/prometheus/alerts.yml", import.meta.url), "utf8");

    const names = new Set(alerts.match(/\bsweetroll_\w+/g));
    expect(names.size).toBeGreaterThan(1);
    for (const name of names) expect(body).toMatch(new RegExp(`^${name}\\{`, "m"));
    const known = Object.values(apiRoutes).map(({ path }) => `/api/v1${path}`);
    const routes = [...alerts.matchAll(/route="([^"]+)"/g)].map(([, route = ""]) => route);
    expect(routes).toHaveLength(1);
    for (const route of routes) expect(known).toContain(route.replace(/:(\w+)/g, "{$1}"));
  });

  it("reports not ready when the database cannot be queried", async () => {
    const { app } = await appWithFailingRoutes({
      query: async () => {
        throw new Error("timeout exceeded when trying to connect");
      },
    });
    const response = await app.inject({ url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "unavailable" });
  });
});

describe.skipIf(!hasTestDatabase)("readiness against PostgreSQL", () => {
  let initialized: TestDatabase;
  let empty: TestDatabase;
  beforeAll(async () => {
    [initialized, empty] = await Promise.all([
      createTestDatabase(),
      createTestDatabase({ initialize: false }),
    ]);
  });
  afterAll(async () => {
    await Promise.all([initialized?.drop(), empty?.drop()]);
  });

  it("is ready only once the schema baseline is applied", async () => {
    const { logger } = capturedLogger();
    const ready = await buildApp({ logger, database: initialized.pool });
    expect((await ready.inject({ url: "/health/ready" })).statusCode).toBe(200);
    const notReady = await buildApp({ logger, database: empty.pool });
    const response = await notReady.inject({ url: "/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: "uninitialized" });
  });
});
