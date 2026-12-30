import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { registerApi } from "../http/api.ts";
import { buildApp } from "../http/app.ts";
import { createIdentity, type Identity } from "../identity/identity.ts";
import { devSignInProvider } from "../identity/provider.ts";
import type { Scope } from "../kernel/principal.ts";
import type { RateLimits } from "../http/rate-limits.ts";
import type { AuthSettings } from "../platform/config.ts";
import { createLogger } from "../platform/logging.ts";

// Builds the real API on a test database and signs people in over HTTP, the
// same way a browser or the scenario runner does.

export const TEST_AUTH: AuthSettings = {
  mode: "dev",
  sessionTtlDays: 1,
  cookieSecure: false,
  allowedOrigins: [],
  personalTokens: true,
};

/** The Origin a browser sends for this test host (inject uses `localhost:80`). */
export const SAME_ORIGIN = "http://localhost";

export type TestApi = { app: FastifyInstance; identity: Identity };

export async function buildTestApi(
  pool: pg.Pool,
  options: { auth?: Partial<AuthSettings>; identity?: Identity; rateLimits?: RateLimits } = {},
): Promise<TestApi> {
  const auth = { ...TEST_AUTH, ...options.auth };
  const identity =
    options.identity ??
    createIdentity({ pool, provider: devSignInProvider(), sessionTtlMs: auth.sessionTtlDays * 86_400_000 });
  const app = await buildApp({
    logger: createLogger("silent"),
    database: pool,
    registerApi: registerApi({
      identity,
      auth,
      kernel: { pool },
      pool,
      checkResponses: true,
      ...(options.rateLimits && { rateLimits: options.rateLimits }),
    }),
  });
  return { app, identity };
}

export function cookieFrom(setCookie: string | string[] | number | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return typeof header === "string" ? (header.split(";")[0] ?? "") : "";
}

export async function signIn(
  app: FastifyInstance,
  name: string,
): Promise<{ cookie: string; userId: string }> {
  const response = await app.inject({
    method: "POST",
    url: "/api/dev/signin",
    payload: { code: `code-${name}`, redirectUri: "http://localhost/callback" },
  });
  if (response.statusCode !== 200) throw new Error(`sign-in as ${name} failed: ${response.body}`);
  return {
    cookie: cookieFrom(response.headers["set-cookie"]),
    userId: response.json<{ userId: string }>().userId,
  };
}

export async function issueToken(
  app: FastifyInstance,
  cookie: string,
  scopes: readonly Scope[],
): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/personal-tokens",
    headers: { cookie, origin: SAME_ORIGIN },
    payload: { label: "test", scopes, expiresInDays: 1 },
  });
  if (response.statusCode !== 201) throw new Error(`token issue failed: ${response.body}`);
  return response.json<{ token: string }>().token;
}
