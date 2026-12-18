import type { ErrorReporter } from "../../src/platform/error-reporting.js";
import { readFile } from "node:fs/promises";
import { createTemplateRepository } from "../../src/campaigns/templatePersistence.js";
import { Client, Pool } from "pg";
import pino from "pino";
import fp from "fastify-plugin";
import type { FastifyInstance, FastifyPluginCallback } from "fastify";

import { createTestOidcClient } from "../../src/identity/adapters/test.js";
import type { VerifiedClaims } from "../../src/identity/oidc.js";
import { createIdentityModule, type Identity } from "../../src/identity/index.js";
import { createSystemAuthoringModule, type SystemAuthoring } from "../../src/systems/authoring.js";
import { createExtensionAuthoringModule, type ExtensionAuthoring } from "../../src/systems/extensions.js";
import {
  createSystemPersistenceRepository,
} from "../../src/systems/implementation/persistence/index.js";
import { createPostgresPublishedExtensionLoader, createPostgresPublishedPackageLoader } from "../../src/systems/implementation/runtime/package-loader.js";
import {
  createSystemRuntime,
  type SystemRuntime,
} from "../../src/systems/runtime.js";
import { createCharactersModule, type Characters } from "../../src/characters/index.js";
import type { SystemDocumentV1 } from "../../src/systems/implementation/package/schema/document.js";
import { d20Document } from "../../src/systems/implementation/package/fixtures/index.js";
import { buildHttpApp } from "../../src/transport/http/app.js";
import { buildAuthHook } from "../../src/transport/http/auth-hook.js";
import { buildCharactersRoutes } from "../../src/transport/http/characters.js";
import { buildDevSignInRoutes } from "../../src/transport/http/dev-signin.js";
import { buildIdentityRoutes } from "../../src/transport/http/identity.js";
import { buildSystemsRoutes } from "../../src/transport/http/systems.js";

export async function createI3Schema(databaseUrl: string, schema: string): Promise<void> {
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  await admin.query(`CREATE SCHEMA ${schema}`);
  await admin.query(`SET search_path TO ${schema}`);
  await admin.query(await readFile(new URL("../../database/schema.sql", import.meta.url), "utf8"));
  await admin.end();
}

export async function dropI3Schema(databaseUrl: string, schema: string): Promise<void> {
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  await admin.query(`DROP SCHEMA ${schema} CASCADE`);
  await admin.end();
}

export function createI3Pool(
  databaseUrl: string,
  schema: string,
  max = 16,
  /** Session default isolation, to prove code does not rely on the server default. */
  defaultTransactionIsolation?: "read committed" | "repeatable read" | "serializable",
): Pool {
  return new Pool({
    connectionString: databaseUrl,
    application_name: schema,
    max,
    onConnect: async (client) => {
      await client.query(`SET search_path TO ${schema}`);
      if (defaultTransactionIsolation !== undefined) {
        await client.query(`SET default_transaction_isolation TO '${defaultTransactionIsolation}'`);
      }
    },
  });
}

export type I3Users = {
  ada: { actorId: string; cookie: string };
  bob: { actorId: string; cookie: string };
};

export type I3AppHandle = {
  app: FastifyInstance;
  identity: Identity;
  authoring: SystemAuthoring;
  extensions: ExtensionAuthoring;
  characters: Characters;
  runtime: SystemRuntime;
  pool: Pool;
  users: I3Users;
};

export type BuildI3AppInput = {
  physicalDiceEnabled?: boolean;
  allowPersonalTokens?: boolean;
  scanImage?: import("../../src/platform/image-processing.js").ImageScanner;
  pool: Pool;
  /** Wraps the runtime (e.g. to count resolve calls); defaults to identity. */
  wrapRuntime?: (runtime: SystemRuntime) => SystemRuntime;
  rollSecret?: string;
  /** Receives the Characters module's unexpected failures (design 11.4). */
  reportError?: ErrorReporter;
  /**
   * I6 Task 9: extra route plugins needing the built modules. Fastify
   * forbids register() after boot, so dependents (campaign HTTP) register
   * here, before ready(), instead of after buildI3App returns.
   */
  extraRoutes?: (modules: {
    identity: Identity;
    authoring: SystemAuthoring;
    extensions: ExtensionAuthoring;
    characters: Characters;
    runtime: SystemRuntime;
  }) => FastifyPluginCallback | FastifyPluginCallback[];
};

/**
 * The fixed test people, plus `code-<name>-<8 hex digits>` for a fresh person
 * per run, which the scenario runner uses against a shared server.
 */
class TestCodes extends Map<string, VerifiedClaims> {
  override get(code: string): VerifiedClaims | undefined {
    const known = super.get(code);
    if (known !== undefined) return known;
    const match = /^code-([a-z]+)-([0-9a-f]{8})$/.exec(code);
    if (match === null) return undefined;
    const [, name = "", run = ""] = match;
    return {
      provider: "test",
      subject: `${name}-${run}`,
      email: `${name}-${run}@example.com`,
      displayName: name.charAt(0).toUpperCase() + name.slice(1),
    };
  }
}

export async function buildI3App(input: BuildI3AppInput): Promise<I3AppHandle> {
  const rollSecret = input.rollSecret ?? "a".repeat(32);
  const identity = createIdentityModule({
    oidc: createTestOidcClient(
      new TestCodes([
        ["code-ada", { provider: "test", subject: "subAda", email: "ada@example.com", displayName: "Ada" }],
        ["code-bob", { provider: "test", subject: "subBob", email: "bob@example.com", displayName: "Bob" }],
        ["code-cara", { provider: "test", subject: "subCara", email: "cara@example.com", displayName: "Cara" }],
        ["code-dan", { provider: "test", subject: "subDan", email: "dan@example.com", displayName: "Dan" }],
        ["code-eve", { provider: "test", subject: "subEve", email: "eve@example.com", displayName: "Eve" }],
        ["code-finn", { provider: "test", subject: "subFinn", email: "finn@example.com", displayName: "Finn" }],
      ]),
    ),
    pool: input.pool,
    sessionTtlMs: 3_600_000,
    allowPersonalTokens: input.allowPersonalTokens ?? false,
  });

  const systemRepository = createSystemPersistenceRepository(input.pool);
  const authoring = createSystemAuthoringModule({
    pool: input.pool,
    scanImage: input.scanImage ?? (async () => "clean" as const),
    repo: systemRepository,
  });
  const extensions = createExtensionAuthoringModule({ pool: input.pool, repo: systemRepository });

  const runtime = createSystemRuntime({
    loadPackage: createPostgresPublishedPackageLoader(input.pool),
  loadExtensionPackage: createPostgresPublishedExtensionLoader(input.pool),
    authoritativeRollSecret: rollSecret,
  });

  const effectiveRuntime = input.wrapRuntime === undefined ? runtime : input.wrapRuntime(runtime);

  const characters = createCharactersModule({
    physicalDiceEnabled: input.physicalDiceEnabled ?? false,
    scanImage: input.scanImage ?? (async () => "clean" as const),
    campaignTemplates:createTemplateRepository(input.pool),
    pool: input.pool,
    runtime: effectiveRuntime,
    authorizeVersionUse: authoring.authorizeVersionUse,
  authorizeExtensionUse: extensions.authorizeExtensionUse,
    listAuthorizedVersions: authoring.listAuthorizedVersions,
    listUpgradeTargets: authoring.listUpgradeTargets,
    describeVersionChoices: authoring.describeVersionChoices,
    listExtensionUpgradeTargets: extensions.listUpgradeTargets,
    describeCompositionChoices: extensions.describeCompositionChoices,
    ...(input.reportError === undefined ? {} : { reportError: input.reportError }),
  });

  const authHook = fp(async (app) => {
    // Injected requests model same-origin browser traffic unless a test
    // supplies its own Origin or Fetch Metadata header.
    app.addHook("onRequest", async (request) => {
      if (request.headers.origin === undefined && request.headers["sec-fetch-site"] === undefined) {
        request.headers = { "sec-fetch-site": "same-origin" };
      }
    });
    await app.register(buildAuthHook({ identity, cookieName: "session", secure: false }));
  });

  const app = buildHttpApp({
    logger: pino({ level: "silent" }),
    pool: input.pool,
    authHook,
  });

  void app.register(buildIdentityRoutes({ identity, physicalDiceEnabled: input.physicalDiceEnabled ?? false, cookieName: "session", secure: false }));
  void app.register(buildSystemsRoutes({ authoring, extensions }));
  void app.register(buildCharactersRoutes({ characters }));
  void app.register(
    buildDevSignInRoutes({
      identity,
      nodeEnv: "test",
      cookieName: "session",
      secure: false,
    }),
  );

  if (input.extraRoutes !== undefined) {
    const routes = input.extraRoutes({ authoring, extensions, characters, runtime, identity });
    for (const plugin of Array.isArray(routes) ? routes : [routes]) {
      void app.register(plugin);
    }
  }

  await app.ready();

  const users = {} as I3Users;
  for (const [code, key] of [
    ["code-ada", "ada"],
    ["code-bob", "bob"],
  ] as const) {
    const response = await app.inject({
      method: "POST",
      url: "/dev/signin",
      payload: { code, redirectUri: "http://localhost/cb" },
    });
    if (response.statusCode !== 200) {
      throw new Error(`dev/signin (${code}) failed: ${response.statusCode} ${response.body}`);
    }
    const body = response.json<{ userId: string }>();
    users[key] = { actorId: body.userId, cookie: idkCookieFromSetCookieResponse(response) };
  }

  return { app, identity, authoring, extensions, characters, runtime, pool: input.pool, users };
}

function idkCookieFromSetCookieResponse(response: {
  headers: { "set-cookie"?: string | string[] };
}): string {
  const setCookie = response.headers["set-cookie"];
  const header = Array.isArray(setCookie) ? setCookie[0] ?? "" : setCookie ?? "";
  return header.split(";")[0] ?? "";
}

/** Builds a d20 document whose v2 breaks the v1 schema (the same
 * transformation used by character authoring tests). */
export function buildD20V2Document(): SystemDocumentV1 {
  const document = structuredClone(d20Document);
  const fields = document.entities[0]!.fields;
  const abilityIndex = fields.findIndex((f) => f.id === "ability");
  fields[abilityIndex]!.id = "ability_score";
  fields.splice(
    fields.findIndex((f) => f.id === "proficient"),
    1,
  );
  fields.push({
    kind: "integer",
    id: "level",
    label: "Level",
    default: 1,
    required: true,
    min: 1,
    max: 20,
    step: 1,
  });
  const abilityElement = document.sheets[0]!.sections[1]!.elements.find(
    (e) => e.kind === "field" && e.fieldId === "ability",
  );
  if (abilityElement?.kind === "field") abilityElement.fieldId = "ability_score";
  const abilityValid = document.expressions.find((e) => e.id === "ability_valid_expr");
  if (abilityValid) abilityValid.source = "fields.ability_score >= 3 && fields.ability_score <= 18";
  const validation = document.validations.find((v) => v.id === "ability_valid");
  if (validation) validation.targetId = "ability_score";
  return document;
}
