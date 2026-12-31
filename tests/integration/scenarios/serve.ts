// Serves the current app on a port, composed the way the scenario harness
// composes it (fresh schema, the d20 fixture, the starter templates,
// public API v1 and token issuance), so the scenario runner can reach it over HTTP:
//
//   npm run scenario:serve                 # prints the base URL
//   SWEETROLL_SCENARIO_BASE_URL=<url> SWEETROLL_SCENARIO_RESET_PATH=/__test/reset-rate-limits \
//     npm run test:scenario
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSceneEventHub } from "../../../src/campaigns/scene-events.js";
import { buildI6Harness } from "../i6-app.js";

const storage = await mkdtemp(join(tmpdir(), "sweetroll-serve-"));
process.env.SWEETROLL_MEDIA_DIR ??= join(storage, "media");
process.env.SWEETROLL_DISPLAY_DIR ??= join(storage, "display");

const sceneEvents = createSceneEventHub({ connection: { connectionString: process.env.TEST_DATABASE_URL } });
await sceneEvents.start();
const harness = await buildI6Harness({
  publicApi: true, scenarioResetRoute: true, starterTemplates: true, sceneEvents, physicalDiceEnabled: true,
});
const address = await harness.app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 0) });
console.info(`Scenario server listening on ${address}`);

async function stop(): Promise<void> {
  await harness.close();
  await sceneEvents.close();
  await rm(storage, { recursive: true, force: true });
  process.exit(0);
}
process.once("SIGTERM", () => void stop());
process.once("SIGINT", () => void stop());
