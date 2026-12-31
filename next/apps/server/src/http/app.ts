import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import Fastify, {
  type FastifyBaseLogger,
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
} from "fastify";
import type { Logger } from "pino";
import { Counter, Histogram, Registry } from "prom-client";

import { isDatabaseUnavailable } from "../platform/failures.ts";
import { isSchemaReady, type SqlRunner } from "../platform/schema.ts";
import { type ErrorCode, envelope, HttpError } from "./errors.ts";
import { serveWebClient, type WebClient } from "./web-client.ts";

export type QueryRunner = SqlRunner;

export type AppDependencies = {
  logger: Logger;
  /** Used for readiness only; feature routes receive their own dependencies. */
  database: QueryRunner;
  metricsToken?: string | undefined;
  /** The proxies whose `X-Forwarded-For` says who the client is. */
  trustedProxies?: readonly string[];
  /** How long a request may take to finish when the server stops. */
  graceMs?: number;
  /** Registers the feature routes; they are mounted under /api. */
  registerApi?: (api: FastifyInstance) => Promise<void> | void;
  /** The built web client, served from every other address. */
  webClient?: WebClient | undefined;
  /** Whether people reach this server over HTTPS, and must from then on. */
  httpsOnly?: boolean;
};

const RETRY_AFTER_SECONDS = "5";
/** An answer that is not a page loads nothing, and no page shows it in a frame. */
const NOTHING = "default-src 'none'; frame-ancestors 'none'";

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const trustedProxies = deps.trustedProxies ?? [];
  const app = Fastify({
    loggerInstance: deps.logger as FastifyBaseLogger,
    // Request IDs are always generated here; a client-supplied header is ignored.
    genReqId: () => randomUUID(),
    requestIdHeader: false,
    trustProxy: trustedProxies.length === 0 ? false : [...trustedProxies],
    bodyLimit: 1024 * 1024,
  });

  if (trustedProxies.length === 0) warnOfUnknownProxy(app);
  stopPromptly(app, deps.graceMs ?? 10_000);

  const metrics = createMetrics();
  app.addHook("onSend", async (request, reply) => {
    reply.header("x-request-id", request.id);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    if (!reply.hasHeader("content-security-policy")) reply.header("content-security-policy", NOTHING);
    if (deps.httpsOnly === true) reply.header("strict-transport-security", "max-age=31536000");
  });
  app.addHook("onResponse", async (request, reply) => {
    const labels = {
      method: request.method,
      route: request.routeOptions.url ?? "unmatched",
      status_code: String(reply.statusCode),
    };
    metrics.requests.inc(labels);
    // A stream lasts as long as someone listens, which says nothing about speed.
    if (!String(reply.getHeader("content-type")).startsWith("text/event-stream")) {
      metrics.duration.observe(labels, reply.elapsedTime / 1000);
    }
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof HttpError) {
      return send(reply, error.code, error.message, request.id, error.details);
    }
    if (error.validation !== undefined) {
      return send(reply, "bad_request", error.message, request.id);
    }
    if (error.statusCode === 413)
      return send(reply, "too_large", "The request body is too large.", request.id);
    if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
      return send(reply, "bad_request", error.message, request.id);
    }
    if (isDatabaseUnavailable(error)) {
      request.log.warn({ err: error }, "database unavailable");
      return send(reply, "temporarily_unavailable", "The service is temporarily unavailable.", request.id);
    }
    request.log.error({ err: error }, "request failed");
    return send(reply, "internal", "An internal error occurred.", request.id);
  });
  app.setNotFoundHandler((request, reply) => send(reply, "not_found", "Not found.", request.id));

  app.get("/health/live", async () => ({ status: "ok" }));
  app.get("/health/ready", async (_request, reply) => {
    try {
      if (!(await isSchemaReady(deps.database))) return reply.code(503).send({ status: "uninitialized" });
      return { status: "ok" };
    } catch {
      return reply.code(503).send({ status: "unavailable" });
    }
  });

  const expected = deps.metricsToken === undefined ? undefined : digest(deps.metricsToken);
  app.get("/metrics", async (request, reply) => {
    if (expected === undefined) return reply.callNotFound();
    const header = request.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
    if (!timingSafeEqual(digest(token), expected)) {
      return send(reply, "unauthenticated", "A valid metrics token is required.", request.id);
    }
    reply.type(metrics.registry.contentType);
    return metrics.registry.metrics();
  });

  const registerApi = deps.registerApi;
  if (registerApi !== undefined) {
    await app.register(
      async (api) => {
        await registerApi(api);
      },
      { prefix: "/api" },
    );
  }
  if (deps.webClient !== undefined) serveWebClient(app, deps.webClient);
  return app;
}

/**
 * Stopping waits for the requests that are being answered, but not for
 * connections that a client opened ahead and never used, and not for ever.
 */
function stopPromptly(app: FastifyInstance, graceMs: number): void {
  const unused = new Set<Socket>();
  app.server.on("connection", (socket: Socket) => {
    unused.add(socket);
    socket.once("close", () => unused.delete(socket));
  });
  app.server.on("request", ({ socket }: IncomingMessage) => unused.delete(socket));
  app.addHook("preClose", async () => {
    for (const socket of unused) socket.destroy();
    setTimeout(() => app.server.closeAllConnections(), graceMs).unref();
  });
}

/** Behind a proxy that is not listed, everyone shares the address, and the limits, of the proxy. */
function warnOfUnknownProxy(app: FastifyInstance): void {
  let warned = false;
  app.addHook("onRequest", async (request) => {
    if (warned || request.headers["x-forwarded-for"] === undefined) return;
    warned = true;
    request.log.warn("a request came through a proxy that TRUSTED_PROXY_CIDRS does not list");
  });
}

function send(reply: FastifyReply, code: ErrorCode, message: string, requestId: string, details?: unknown) {
  if (code === "temporarily_unavailable" && !reply.hasHeader("retry-after"))
    reply.header("retry-after", RETRY_AFTER_SECONDS);
  return reply.code(new HttpError(code, message).status).send(envelope(code, message, requestId, details));
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function createMetrics() {
  const registry = new Registry();
  const labelNames = ["method", "route", "status_code"] as const;
  return {
    registry,
    requests: new Counter({
      name: "sweetroll_http_requests_total",
      help: "Completed HTTP requests",
      labelNames,
      registers: [registry],
    }),
    duration: new Histogram({
      name: "sweetroll_http_request_duration_seconds",
      help: "HTTP response duration in seconds",
      labelNames,
      buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.3, 0.5, 1, 2.5, 5, 10],
      registers: [registry],
    }),
  };
}
