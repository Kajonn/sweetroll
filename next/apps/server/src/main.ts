import { registerApi } from "./http/api.ts";
import { buildApp } from "./http/app.ts";
import { createIdentity } from "./identity/identity.ts";
import { devSignInProvider } from "./identity/provider.ts";
import { loadConfig } from "./platform/config.ts";
import { createPool } from "./platform/database.ts";
import { createLogger } from "./platform/logging.ts";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const pool = createPool(config.databaseUrl, logger, config.pool);
const identity = createIdentity({
  pool,
  // No external provider is configured yet. With development sign-in locked
  // the provider is never reached, because the sign-in route is not served.
  provider: devSignInProvider(),
  sessionTtlMs: config.auth.sessionTtlDays * 86_400_000,
});
const app = await buildApp({
  logger,
  database: pool,
  metricsToken: config.metricsToken,
  registerApi: registerApi({
    identity,
    auth: config.auth,
    kernel: { pool },
    pool,
    checkResponses: config.nodeEnv !== "production",
  }),
});
logger.info({ authMode: config.auth.mode }, "sign-in mode");

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "shutting down");
  await app.close();
  await pool.end();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.host, port: config.port });
