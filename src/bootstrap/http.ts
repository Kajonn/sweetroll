import { createTemplateRepository } from "../campaigns/templatePersistence.js";
import { seedReferenceTemplatesOnStart } from "./startup-seed.js";
import { sharedPackageCache } from "../systems/implementation/runtime/package-cache.js";
import { loadConfig, createErrorReporter, createLogger, createPool } from "../platform/index.js";
import { loadCampaignLimits } from "../platform/config.js";
import { pruneExpiredRows, startPruneScheduler, type PruneScheduler } from "../platform/prune.js";
import { createIdentityModule } from "../identity/index.js";
import { createTestOidcClient } from "../identity/adapters/test.js";
import { createSystemAuthoringModule } from "../systems/authoring.js";
import { createExtensionAuthoringModule } from "../systems/extensions.js";
import { createCharactersModule } from "../characters/index.js";
import { createCampaignPlacement } from "../characters/campaignPlacement.js";
import { createCampaignsModule } from "../campaigns/index.js";
import { createPhysicalDiceStreams } from "../campaigns/physical-dice-stream.js";
import { createSceneEventHub } from "../campaigns/scene-events.js";
import {
  createSystemPersistenceRepository,
  seedReferenceTemplates,
} from "../systems/implementation/persistence/index.js";
import { createSystemRuntime } from "../systems/runtime.js";
import { createPostgresPublishedExtensionLoader, createPostgresPublishedPackageLoader } from "../systems/implementation/runtime/package-loader.js";
import { buildPublicApi, publicApiPrefix } from "../transport/http/public-api/index.js";
import { buildPersonalTokenRoutes } from "../transport/http/personal-tokens.js";
import { buildAuthHook } from "../transport/http/auth-hook.js";
import { buildDevSignInRoutes, resolveAuthMode } from "../transport/http/dev-signin.js";
import {
  buildCampaignsRoutes,
  buildCharactersRoutes,
  buildHttpApp,
  buildIdentityRoutes,
  buildSystemsRoutes,
} from "../transport/http/index.js";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const pool = createPool(config.databaseUrl, logger, config.databasePool);
// Design 11.4: modules report unexpected failures with the request ID.
const reportError = createErrorReporter(logger);
// Every published-package loader in the process shares this cache (issue #112).
sharedPackageCache.configure(config.packageCache);

// Reference template fixtures are global rows (NULL owner, link) used by
// CloneFromTemplate. Insert missing fixtures without rewriting published versions.
// db:init (Railway's pre-deploy command) is the authoritative seed. A briefly
// unavailable database does not stop startup (issue #103), but a missing or
// broken schema does: the process must not serve without its tables.
try {
  await seedReferenceTemplatesOnStart(() => seedReferenceTemplates(pool), logger);
} catch (error) {
  logger.fatal({ err: error }, "HTTP process cannot start: the database schema is missing or invalid (run db:init)");
  await pool.end();
  process.exit(1);
}

// Non-production runs seed a deterministic test OIDC client so the dev sign-in
// route can authenticate. Production runs use an empty map: the production
// OIDC adapter is deferred, so /dev/signin is gated off and OIDC resolves no
// codes through this path (session resolve/sign-out over HTTP remain fully
// functional).
//
// Test-only exception for production-browser offline acceptance (Task 11):
// `SWEETROLL_TEST_AUTH=1` seeds two isolated test identities and registers
// `/dev/signin` even in production. The production UI never renders the dev
// sign-in panel, so browser contexts authenticate through that endpoint
// directly via the offline test-auth fixture — never through a production
// synthetic user or production UI affordance.
const testAuthEnabled = process.env.SWEETROLL_TEST_AUTH === "1";
// Single rule for `/dev/*` registration (shared with dev-signin via
// resolveAuthMode): non-production, or production with explicit
// SWEETROLL_TEST_AUTH=1 for offline/prod-test configs. No production OIDC
// provider adapter exists; this only gates the deterministic test adapter.
const authMode = resolveAuthMode(config.nodeEnv, testAuthEnabled);
logger.info(
  {
    authMode,
    devRoutes: authMode !== "locked",
    nodeEnv: config.nodeEnv,
    testAuth: testAuthEnabled,
  },
  `auth mode active: ${authMode} (dev sign-in routes ${authMode !== "locked" ? "enabled" : "disabled"})`,
);
const seed = new Map([
  ["code-dev", { displayName: "Dev User", email: "dev@example.com", provider: "test", subject: "dev-1" }],
  ["code-test-a", { displayName: "Offline Test A", email: "offline-a@example.com", provider: "test", subject: "offline-test-a" }],
  ["code-test-b", { displayName: "Offline Test B", email: "offline-b@example.com", provider: "test", subject: "offline-test-b" }],
  ["code-journey-gm", { displayName: "Journey GM", email: "journey-gm@example.com", provider: "test", subject: "journey-gm" }],
  ["code-journey-p1", { displayName: "Journey Player One", email: "journey-p1@example.com", provider: "test", subject: "journey-p1" }],
  ["code-journey-p2", { displayName: "Journey Player Two", email: "journey-p2@example.com", provider: "test", subject: "journey-p2" }],
  ["code-journey-p3", { displayName: "Journey Player Three", email: "journey-p3@example.com", provider: "test", subject: "journey-p3" }],
  ["code-journey-p4", { displayName: "Journey Player Four", email: "journey-p4@example.com", provider: "test", subject: "journey-p4" }],
  ["code-journey-p5", { displayName: "Journey Player Five", email: "journey-p5@example.com", provider: "test", subject: "journey-p5" }],
]);

const identity = createIdentityModule({
  oidc:
    authMode === "locked"
      ? createTestOidcClient(new Map())
      : createTestOidcClient(seed),
  pool,
  sessionTtlMs: config.sessionTtlDays * 86_400_000,
  // Hosted token issuance requires a real sign-in provider. The current
  // deterministic provider is only suitable for local API development.
  allowPersonalTokens: config.nodeEnv !== "production" && process.env.SWEETROLL_LOCAL_API_TOKENS === "1",
  reportError,
});

const systemRepository = createSystemPersistenceRepository(pool);
const authoring = createSystemAuthoringModule({
  pool,
  repo: systemRepository,
  reportError,
});
const extensionAuthoring = createExtensionAuthoringModule({ pool, repo: systemRepository, reportError });

const runtime = createSystemRuntime({
  loadPackage: createPostgresPublishedPackageLoader(pool),
  loadExtensionPackage: createPostgresPublishedExtensionLoader(pool),
  authoritativeRollSecret: config.authoritativeRollSecret,
  reportError,
});

const characters = createCharactersModule({
  physicalDiceEnabled: config.physicalDiceEnabled,
    campaignTemplates:createTemplateRepository(pool),
  pool,
  runtime,
  authorizeVersionUse: authoring.authorizeVersionUse,
  authorizeExtensionUse: extensionAuthoring.authorizeExtensionUse,
  listAuthorizedVersions: authoring.listAuthorizedVersions,
  listUpgradeTargets: authoring.listUpgradeTargets,
  describeVersionChoices: authoring.describeVersionChoices,
  listExtensionUpgradeTargets: extensionAuthoring.listUpgradeTargets,
  describeCompositionChoices: extensionAuthoring.describeCompositionChoices,
  reportError,
});

// I6 Task 9 (fix): one shared campaign policy/placement implementation. The
// same instance backs the Campaigns module — both departure return and the
// module-owned placement transactions (create/assign/claim/adopt). The
// campaign HTTP adapter receives { campaigns, characters, runtime } only:
// transaction ownership and generation resolution live in the owning module,
// and the post-commit reads reuse the Characters entry point. Characters
// resolves campaign authorization through the same relational policy
// tables and predicates, never a second copy.
const placementLimits = loadCampaignLimits();
const placement = createCampaignPlacement({
  pool,
  runtime,
  maxAttachedCharacters: placementLimits.maxAttachedCharacters,
  reportError,
});
// Scene streaming: one dedicated LISTEN connection per process, separate
// from the request pool. Until it is listening, display streams answer 503
// and displays retry; it reconnects by itself after a failure.
const sceneEvents = createSceneEventHub({ connection: { connectionString: config.databaseUrl }, logger });
void sceneEvents.start().catch((error: unknown) => {
  logger.warn({ err: error }, "scene event listener not ready; retrying");
});
const campaigns = createCampaignsModule({
  sceneEvents,
  pool,
  limits: placementLimits,
  charactersPlacement: placement,
    loadTemplatePackage:createPostgresPublishedPackageLoader(pool),
    authorizeExtensionUse: extensionAuthoring.authorizeExtensionUse,
    listUpgradeTargets: authoring.listUpgradeTargets,
    describeVersionChoices: authoring.describeVersionChoices,
    listExtensionUpgradeTargets: extensionAuthoring.listUpgradeTargets,
    describeCompositionChoices: extensionAuthoring.describeCompositionChoices,
  reportError,
});

const app = buildHttpApp({
  logger,
  pool,
  metricsToken: config.metricsToken,
  hsts: config.cookieSecure || config.nodeEnv === "production",
  trustedProxyCidrs: config.trustedProxyCidrs ?? [],
  authHook: buildAuthHook({
    identity,
    cookieName: config.sessionCookieName,
    secure: config.cookieSecure,
    allowedOrigins: config.allowedOrigins,
  }),
});

const { registerStaticServing, registerApiRoutes } = await import("../transport/http/static.js");
const serveStatic = process.env.SWEETROLL_SERVE_STATIC === "1";
void app.register(registerStaticServing, {
  distDir: "web/dist",
  enabled: serveStatic,
  physicalDiceEnabled: config.physicalDiceEnabled,
});

registerApiRoutes(app, [
  buildIdentityRoutes({
    identity,
    physicalDiceEnabled: config.physicalDiceEnabled,
    cookieName: config.sessionCookieName,
    secure: config.cookieSecure,
  }),
  buildPersonalTokenRoutes({ identity }),
  buildSystemsRoutes({ authoring, extensions: extensionAuthoring }),
  buildCharactersRoutes({ characters }),
  buildCampaignsRoutes({
    campaigns, characters, runtime, identity,
    ...(config.physicalDiceEnabled && {physicalDiceStreams:createPhysicalDiceStreams({pool,hub:sceneEvents,reportError})}),
  }),
], serveStatic, { pool });
void app.register(buildPublicApi({ identity, authoring, characters, pool, campaigns, runtime, extensions: extensionAuthoring }), { prefix: publicApiPrefix });
void app.register(
  buildDevSignInRoutes({
    identity,
    nodeEnv: config.nodeEnv,
    cookieName: config.sessionCookieName,
    secure: config.cookieSecure,
    allowInProduction: testAuthEnabled,
  }),
);

// Expired-row retention (design 12.3/13.1): every replica schedules it; the
// advisory lock inside pruneExpiredRows lets only one prune at a time.
let pruneScheduler: PruneScheduler | null = null;
if (config.pruneIntervalMs > 0) {
  pruneScheduler = startPruneScheduler({
    intervalMs: config.pruneIntervalMs,
    logger,
    run: () => pruneExpiredRows(pool),
  });
} else {
  logger.info({ event: "prune_disabled" }, "expired-row pruning disabled (SWEETROLL_PRUNE_INTERVAL_MS=0)");
}

const shutdown = async (signal: string) => {
  logger.info({ signal }, "shutting down HTTP process");
  pruneScheduler?.stop();
  await app.close();
  await sceneEvents.close();
  await pool.end();
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ host: config.host, port: config.port });
} catch (error) {
  logger.fatal({ err: error }, "HTTP process failed to start");
  pruneScheduler?.stop();
  await pool.end();
  process.exitCode = 1;
}
