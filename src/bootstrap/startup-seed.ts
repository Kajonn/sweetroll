import type { Logger } from "pino";

import { isDatabaseUnavailable } from "../platform/error-reporting.js";

export type StartupSeedResult = { systemsInserted: number; versionsInserted: number };

/**
 * The HTTP process's copy of the reference-template seed (db:init remains the
 * authoritative one). A database that is briefly unreachable at restart must
 * not stop the process before it can listen, so a connection failure is
 * logged and startup continues; /health/ready then reports the database until
 * it is reachable (issue #103). Any other failure, above all a missing schema
 * (db:init never ran, SQLSTATE 42P01), is rethrown so startup stops instead of
 * serving an application without its tables.
 */
export async function seedReferenceTemplatesOnStart(
  seed: () => Promise<StartupSeedResult>,
  logger: Pick<Logger, "info" | "warn">,
): Promise<void> {
  try {
    const seeded = await seed();
    if (seeded.systemsInserted > 0 || seeded.versionsInserted > 0) {
      logger.info(
        { systemsInserted: seeded.systemsInserted, versionsInserted: seeded.versionsInserted },
        "reference templates seeded",
      );
    }
  } catch (error) {
    if (!isDatabaseUnavailable(error)) throw error;
    logger.warn({ err: error }, "reference template seed skipped: the database is unavailable; db:init remains the authoritative seed");
  }
}
