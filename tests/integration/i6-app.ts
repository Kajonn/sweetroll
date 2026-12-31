import {createPostgresPublishedPackageLoader} from "../../src/systems/implementation/runtime/package-loader.js";
import { randomUUID } from "node:crypto";

import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";

import { createCampaignsModule, type Campaigns } from "../../src/campaigns/index.js";
import type { DisplayObserver } from "../../src/campaigns/display.js";
import { createPhysicalDiceStreams } from "../../src/campaigns/physical-dice-stream.js";
import type { SceneEventHub } from "../../src/campaigns/scene-events.js";
import {
  createCampaignPlacement,
  type CampaignPlacement,
} from "../../src/characters/campaignPlacement.js";
import { buildCampaignsRoutes } from "../../src/transport/http/campaigns.js";
import { buildPersonalTokenRoutes } from "../../src/transport/http/personal-tokens.js";
import { buildPublicApi, publicApiPrefix } from "../../src/transport/http/public-api/index.js";
import type { Characters } from "../../src/characters/index.js";
import { DEFAULT_CAMPAIGN_LIMITS, type CampaignLimits } from "../../src/platform/config.js";
import type { RequestContext } from "../../src/systems/authoring.js";
import type { SystemRuntime } from "../../src/systems/runtime.js";
import { seedReferenceTemplates } from "../../src/systems/implementation/persistence/index.js";
import {
  d20Document,
  d6SuccessPoolDocument,
} from "../../src/systems/implementation/package/fixtures/index.js";
import type { SystemDocumentV1 } from "../../src/systems/implementation/package/schema/document.js";

import {
  buildI3App,
  createI3Pool,
  createI3Schema,
  dropI3Schema,
  type I3AppHandle,
} from "./i3-app.js";

export type TestActor = { actorId: string; cookie: string };

export type I6Harness = {
  app: FastifyInstance;
  /** Schema-scoped connection string (search_path set) for extra processes. */
  databaseUrl: string;
  schema: string;
  pool: Pool;
  campaigns: Campaigns;
  characters: Characters;
  placement: CampaignPlacement;
  runtime: SystemRuntime;
  users: { gm: TestActor; player: TestActor; other: TestActor; outsider: TestActor };
  /** A real published fixture version owned by gm. */
  versionId: string;
  /** System owning versionId. */
  systemId: string;
  /** A genuinely different real published fixture version owned by other. */
  otherVersionId: string;
  /** System owning otherVersionId. */
  otherSystemId: string;
  close(): Promise<void>;
};

export function ctxFor(actor: TestActor, requestId: string = randomUUID()): RequestContext {
  return { actorId: actor.actorId, requestId };
}

type CookieHolder = { cookie: string };

async function publishVersion(
  app: I3AppHandle,
  user: CookieHolder,
  document: SystemDocumentV1,
  opts: { name: string; semanticVersion: string },
): Promise<{ systemId: string; versionId: string }> {
  const create = await app.app.inject({
    method: "POST",
    url: "/systems",
    headers: { cookie: user.cookie },
    payload: { source: { kind: "blank", name: opts.name }, idempotencyKey: `sys-${randomUUID()}` },
  });
  if (create.statusCode !== 201) {
    throw new Error(`system create failed: ${create.statusCode} ${create.body}`);
  }
  const workspace = create.json().workspace;
  const systemId = workspace.system.systemId as string;
  const initialRevision = workspace.draft?.revision ?? 1;

  const save = await app.app.inject({
    method: "PUT",
    url: `/systems/${systemId}/draft`,
    headers: { cookie: user.cookie },
    payload: { expectedRevision: initialRevision, document },
  });
  if (save.statusCode !== 200) {
    throw new Error(`draft save failed: ${save.statusCode} ${save.body}`);
  }
  const draftRevision = save.json().workspace.draft.revision as number;

  const publish = await app.app.inject({
    method: "POST",
    url: `/systems/${systemId}/publish`,
    headers: { cookie: user.cookie },
    payload: {
      expectedRevision: draftRevision,
      semanticVersion: opts.semanticVersion,
      releaseNotes: "",
      idempotencyKey: `pub-${randomUUID()}`,
      acknowledgeBreaking: true,
    },
  });
  if (publish.statusCode !== 200) {
    throw new Error(`publish failed: ${publish.statusCode} ${publish.body}`);
  }
  return { systemId, versionId: publish.json().version.versionId as string };
}

function cookieFromSignIn(response: {
  headers: { "set-cookie"?: string | string[] };
}): string {
  const setCookie = response.headers["set-cookie"];
  const header = Array.isArray(setCookie) ? (setCookie[0] ?? "") : (setCookie ?? "");
  return header.split(";")[0] ?? "";
}

export async function buildI6Harness(input?: {
  physicalDiceEnabled?: boolean;
  scanImage?: import("../../src/platform/image-processing.js").ImageScanner;
  /** Wraps the runtime (e.g. to stall resolution for race tests). */
  wrapRuntime?: (runtime: SystemRuntime) => SystemRuntime;
  document?:SystemDocumentV1;
  /** Overrides the shared campaign limits (e.g. tiny maxAttachedCharacters). */
  limits?: CampaignLimits;
  /** Scene streaming: per-process change hub (null disables streams). */
  sceneEvents?: SceneEventHub | null;
  displayObserver?: DisplayObserver;
  displayStream?: { heartbeatMs?: number; stallTimeoutMs?: number };
  /** Registers public API v1 and cookie token issuance at /me/personal-tokens. */
  publicApi?: boolean;
  /**
   * Adds `POST /__test/reset-rate-limits`, which empties the API rate-limit
   * table, so the scenario runner can reset budgets over HTTP.
   */
  scenarioResetRoute?: boolean;
  /** Seeds the starter templates, as `db:init` does for a real database. */
  starterTemplates?: boolean;
  /** Session default isolation for every pooled connection (default: the server's). */
  defaultTransactionIsolation?: "read committed" | "repeatable read" | "serializable";
}): Promise<I6Harness> {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.length === 0) {
    throw new Error("TEST_DATABASE_URL is required for the I6 harness");
  }
  const schema = `i6_${randomUUID().replaceAll("-", "")}`;
  await createI3Schema(databaseUrl, schema);
  const pool = createI3Pool(databaseUrl, schema, 16, input?.defaultTransactionIsolation);
  if (input?.starterTemplates) await seedReferenceTemplates(pool);

  // I6 Task 9 (fix): campaign HTTP registers pre-boot through extraRoutes
  // (Fastify forbids register() after boot). The factory closes over pool
  // and stashes the single shared placement/module pair: the placement backs
  // the Campaigns module (departure return + module-owned placement
  // transactions) while the adapter receives { campaigns, characters,
  // runtime } only.
  let placement!: CampaignPlacement;
  let campaigns!: Campaigns;
  const handle = await buildI3App({
    physicalDiceEnabled: input?.physicalDiceEnabled ?? false,
    ...(input?.scanImage ? { scanImage: input.scanImage } : {}),
    pool,
    wrapRuntime: input?.wrapRuntime,
    allowPersonalTokens: input?.publicApi ?? false,
    extraRoutes: ({ authoring, extensions, characters, runtime, identity }) => {
      const limits = input?.limits ?? DEFAULT_CAMPAIGN_LIMITS;
      placement = createCampaignPlacement({
        pool,
        runtime,
        maxAttachedCharacters: limits.maxAttachedCharacters,
      });
      campaigns = createCampaignsModule({
        sceneEvents: input?.sceneEvents ?? null,
        displayObserver: input?.displayObserver,
        displayStream: input?.displayStream,
        scanImage: input?.scanImage ?? (async () => "clean" as const),
        pool,
        limits,
        charactersPlacement: placement,
    loadTemplatePackage:createPostgresPublishedPackageLoader(pool),
    authorizeExtensionUse: extensions.authorizeExtensionUse,
    listUpgradeTargets: authoring.listUpgradeTargets,
    describeVersionChoices: authoring.describeVersionChoices,
    listExtensionUpgradeTargets: extensions.listUpgradeTargets,
    describeCompositionChoices: extensions.describeCompositionChoices,
      });
      const throws = input?.physicalDiceEnabled && input.sceneEvents
        ? { physicalDiceStreams: createPhysicalDiceStreams({ pool, hub: input.sceneEvents }) } : {};
      const browser = buildCampaignsRoutes({ campaigns, characters, runtime, identity, ...throws });
      if (!input?.publicApi) return browser;
      return [
        browser,
        buildPersonalTokenRoutes({ identity }),
        (app, _opts, done) => {
          void app.register(buildPublicApi({ identity, authoring, characters, runtime, campaigns, pool, extensions }), { prefix: publicApiPrefix });
          if (input?.scenarioResetRoute) {
            app.post("/__test/reset-rate-limits", async (_request, reply) => {
              await pool.query("DELETE FROM public_api_rate_limits");
              return reply.code(204).send();
            });
          }
          done();
        },
      ];
    },
  });

  async function signIn(code: string): Promise<TestActor> {
    const response = await handle.app.inject({
      method: "POST",
      url: "/dev/signin",
      payload: { code, redirectUri: "http://localhost/cb" },
    });
    if (response.statusCode !== 200) {
      throw new Error(`dev/signin (${code}) failed: ${response.statusCode} ${response.body}`);
    }
    const body = response.json<{ userId: string }>();
    return { actorId: body.userId, cookie: cookieFromSignIn(response) };
  }

  const other = await signIn("code-cara");
  const outsider = await signIn("code-dan");
  const users: I6Harness["users"] = {
    gm: handle.users.ada,
    player: handle.users.bob,
    other,
    outsider,
  };

  const gmVersion = await publishVersion(handle, users.gm, input?.document ?? d20Document, {
    name: "GM d20",
    semanticVersion: "1.0.0",
  });
  const otherVersion = await publishVersion(handle, users.other, d6SuccessPoolDocument, {
    name: "Other d6 pool",
    semanticVersion: "1.0.0",
  });

  return {
    app: handle.app,
    databaseUrl,
    schema,
    pool,
    campaigns,
    characters: handle.characters,
    placement,
    runtime: handle.runtime,
    users,
    versionId: gmVersion.versionId,
    systemId: gmVersion.systemId,
    otherVersionId: otherVersion.versionId,
    otherSystemId: otherVersion.systemId,
    close: async () => {
      await handle.app.close();
      await pool.end();
      await dropI3Schema(databaseUrl, schema);
    },
  };
}
