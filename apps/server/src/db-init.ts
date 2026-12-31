// Applies the schema baseline and adds the starter templates. Runs as the role that owns the schema
// (DATABASE_ADMIN_URL); the server itself connects as the runtime role.
import pg from "pg";

import { seedStarterTemplates } from "./features/systems/starter-templates.ts";
import { createLogger } from "./platform/logging.ts";
import { initializeDatabase } from "./platform/schema.ts";

const logger = createLogger("info");
const adminUrl = process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL;
if (adminUrl === undefined || adminUrl.length === 0) {
  logger.fatal("DATABASE_ADMIN_URL or DATABASE_URL is required");
  process.exit(1);
}
const runtimeRole = process.env.DATABASE_RUNTIME_ROLE;

const client = new pg.Client({ connectionString: adminUrl });
await client.connect();
try {
  const outcome = await initializeDatabase(client, runtimeRole === "" ? undefined : runtimeRole);
  await seedStarterTemplates(client);
  logger.info({ outcome, runtimeRole: runtimeRole ?? null }, "database initialized");
} finally {
  await client.end();
}
