import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { createCharacterServices } from "../features/characters/services.ts";
import { createSystemServices, type SystemServices } from "../features/systems/services.ts";
import { type ApiDependencies, registerApi } from "../http/api.ts";
import { buildApp } from "../http/app.ts";
import type { RateLimits } from "../http/rate-limits.ts";
import { createIdentity, type Identity } from "../identity/identity.ts";
import { devSignInProvider } from "../identity/provider.ts";
import { type AssetStore, createAssetStore } from "../kernel/asset-store.ts";
import type { ChangeHub } from "../kernel/change-hub.ts";
import type { Scope } from "../kernel/principal.ts";
import { createAssetFiles } from "../platform/asset-files.ts";
import type { AuthSettings } from "../platform/config.ts";
import { unavailableScanner } from "../platform/image-scanner.ts";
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

export const TEST_ROLL_SECRET = "test-roll-secret-of-at-least-32-bytes";

/** The Origin a browser sends for this test host (inject uses `localhost:80`). */
export const SAME_ORIGIN = "http://localhost";

export type TestApi = { app: FastifyInstance; identity: Identity; systems: SystemServices };

export async function buildTestApi(
  pool: pg.Pool,
  options: {
    auth?: Partial<AuthSettings>;
    identity?: Identity;
    rateLimits?: RateLimits;
    /** Without one, uploads are refused as the scanner is unavailable. */
    assets?: AssetStore;
    /** Without one, nobody can follow changes. */
    hub?: ChangeHub;
    streams?: ApiDependencies["streams"];
    simulatedDice?: boolean;
  } = {},
): Promise<TestApi> {
  const auth = { ...TEST_AUTH, ...options.auth };
  const identity =
    options.identity ??
    createIdentity({ pool, provider: devSignInProvider(), sessionTtlMs: auth.sessionTtlDays * 86_400_000 });
  const assets =
    options.assets ??
    createAssetStore({ pool, files: createAssetFiles("/nonexistent"), scan: unavailableScanner });
  const systems = createSystemServices({ pool, assets });
  const app = await buildApp({
    logger: createLogger("silent"),
    database: pool,
    registerApi: registerApi({
      identity,
      auth,
      kernel: { pool },
      pool,
      systems,
      characters: createCharacterServices({
        systems,
        rollSecret: TEST_ROLL_SECRET,
        simulatedDice: options.simulatedDice ?? false,
      }),
      checkResponses: true,
      ...(options.rateLimits && { rateLimits: options.rateLimits }),
      ...(options.hub && { hub: options.hub }),
      ...(options.streams && { streams: options.streams }),
    }),
  });
  return { app, identity, systems };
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

export type TestReply<T> = { status: number; body: T; headers: Record<string, unknown>; bytes: Buffer };
export type TestClient = {
  readonly userId: string;
  readonly cookie: string;
  call<T = Record<string, unknown>>(method: string, path: string, payload?: object): Promise<TestReply<T>>;
};

/** Signs someone in and calls `/api/v1` as them, with a new idempotency key wherever `key()` is used. */
export async function clientFor(app: FastifyInstance, name: string): Promise<TestClient> {
  const { cookie, userId } = await signIn(app, `${name}-${randomBytes(4).toString("hex")}`);
  return {
    userId,
    cookie,
    async call(method, path, payload) {
      const response = await app.inject({
        method: method as "GET",
        url: `/api/v1${path}`,
        headers: { cookie, origin: SAME_ORIGIN },
        ...(payload && { payload }),
      });
      const isJson = String(response.headers["content-type"]).startsWith("application/json");
      return {
        status: response.statusCode,
        body: (isJson ? response.json() : undefined) as never,
        headers: response.headers,
        bytes: response.rawPayload,
      };
    },
  };
}

export const key = (): { idempotencyKey: string } => ({ idempotencyKey: randomUUID() });

/** Budgets that a test does not reach. */
export const GENEROUS_LIMITS: RateLimits = {
  readsPerMinute: 100_000,
  anonymousPerMinute: 100_000,
  displayReadsPerMinute: 100_000,
  pairingsPerMinute: 100_000,
  wrongCodesPerMinute: 100_000,
  writesPerMinute: { write: 100_000, validate: 100_000, publish: 100_000, upload: 100_000 },
};
