import { defineConfig } from "vitest/config";

import { DEFAULT_DATABASE_POOL_SETTINGS } from "./src/platform/config.ts";

// Issue #111: every PostgreSQL connection a test opens gets the request pool's
// production timeouts, so code that only works without them fails here as it
// would in production. node-postgres sends PGOPTIONS at connect time; a pool
// that sets its own timeouts still overrides these, and a PGOPTIONS set by the
// caller (for example a different default isolation) is appended and wins.
const timeouts = DEFAULT_DATABASE_POOL_SETTINGS;
const productionTimeouts = [
  `-c statement_timeout=${timeouts.statementTimeoutMs}`,
  `-c lock_timeout=${timeouts.lockTimeoutMs}`,
  `-c idle_in_transaction_session_timeout=${timeouts.idleInTransactionTimeoutMs}`,
].join(" ");

export default defineConfig({
  test: {
    exclude: ["node_modules", "dist", "web/**"],
    env: {
      PGOPTIONS: [productionTimeouts, process.env.PGOPTIONS].filter(Boolean).join(" "),
    },
  },
});
