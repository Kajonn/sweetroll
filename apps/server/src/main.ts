import { createCharacterServices } from "./features/characters/services.ts";
import { createSystemServices } from "./features/systems/services.ts";
import { registerApi } from "./http/api.ts";
import { buildApp } from "./http/app.ts";
import { loadWebClient } from "./http/web-client.ts";
import { createIdentity } from "./identity/identity.ts";
import { devSignInProvider } from "./identity/provider.ts";
import { createAssetStore } from "./kernel/asset-store.ts";
import { startChangeHub } from "./kernel/change-hub.ts";
import { startMaintenance } from "./kernel/maintenance.ts";
import { createAssetFiles } from "./platform/asset-files.ts";
import { loadConfig } from "./platform/config.ts";
import { createPool } from "./platform/database.ts";
import { createErrorReporter } from "./platform/failures.ts";
import { scannerFor } from "./platform/image-scanner.ts";
import { createLogger } from "./platform/logging.ts";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const pool = createPool(config.databaseUrl, logger, config.pool);
const reportError = createErrorReporter(logger);
const assets = createAssetStore({
  pool,
  files: createAssetFiles(config.images.directory),
  scan: scannerFor(config.images.scanner),
  reportError,
});
const identity = createIdentity({
  pool,
  // No external provider is configured yet. With development sign-in locked
  // the provider is never reached, because the sign-in route is not served.
  provider: devSignInProvider(),
  sessionTtlMs: config.auth.sessionTtlDays * 86_400_000,
});
const systems = createSystemServices({ pool, assets, reportError });
const hub = await startChangeHub({ databaseUrl: config.databaseUrl, reportError });
const app = await buildApp({
  logger,
  database: pool,
  metricsToken: config.metricsToken,
  trustedProxies: config.trustedProxies,
  webClient: config.webClientDirectory ? await loadWebClient(config.webClientDirectory) : undefined,
  httpsOnly: config.auth.cookieSecure,
  registerApi: registerApi({
    identity,
    auth: config.auth,
    kernel: { pool },
    pool,
    systems,
    characters: createCharacterServices({
      systems,
      rollSecret: config.rollSecret,
      simulatedDice: config.simulatedDice,
    }),
    hub,
    reportError,
    checkResponses: config.nodeEnv !== "production",
  }),
});
logger.info({ authMode: config.auth.mode }, "sign-in mode");
if (config.images.scanner === undefined) logger.warn("no image scanner is configured; uploads are refused");
const stopMaintenance = startMaintenance({ pool, assets, reportError }, config.pruneIntervalMs);

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "shutting down");
  await app.close();
  await hub.close();
  await stopMaintenance();
  await pool.end();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.host, port: config.port });
