import { sampleRoutes } from "@sweetroll/contracts";
import { playExtensionSample, playSystemSample } from "../features/characters/sample.ts";
import type { SystemServices } from "../features/systems/services.ts";
import { commandResult } from "./commands.ts";
import type { Mount } from "./router.ts";

export function registerSampleRoutes(mount: Mount, services: SystemServices): void {
  mount(sampleRoutes.playSystemSample, async ({ principal, params, body, reply }) =>
    commandResult(reply, await playSystemSample(services, principal, params.systemId, body)),
  );

  mount(sampleRoutes.playExtensionSample, async ({ principal, params, body, reply }) =>
    commandResult(reply, await playExtensionSample(services, principal, params.extensionId, body)),
  );
}
