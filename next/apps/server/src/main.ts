import { buildApp } from "./http/app.ts";
import { loadConfig } from "./platform/config.ts";
import { createPool } from "./platform/database.ts";
import { createLogger } from "./platform/logging.ts";

const config = loadConfig();
const logger = createLogger(config.logLevel);
const pool = createPool(config.databaseUrl, logger, config.pool);
const app = await buildApp({ logger, database: pool, metricsToken: config.metricsToken });

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "shutting down");
  await app.close();
  await pool.end();
  process.exit(0);
}
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.host, port: config.port });
