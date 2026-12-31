import { physicalRollRoutes } from "@sweetroll/contracts";
import { listTableThrows } from "../features/campaigns/table-throws.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { prepareThrow, settleThrow } from "../features/characters/throws.ts";
import { commandResult, splitCommand } from "./commands.ts";
import type { Mount } from "./router.ts";

export function registerPhysicalRollRoutes(mount: Mount, services: CharacterServices): void {
  mount(physicalRollRoutes.preparePhysicalRoll, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await prepareThrow(services, principal, params.characterId, input, meta));
  });
  mount(physicalRollRoutes.settlePhysicalRoll, async ({ principal, params, body, request, reply }) => {
    const { characterId, attemptId: throwId } = params;
    const settling = settleThrow(services, principal, { characterId, throwId }, body, request.id);
    return commandResult(reply, await settling);
  });
  mount(physicalRollRoutes.listTableThrows, async ({ principal, params, reply }) =>
    commandResult(reply, await listTableThrows(services.pool, principal, params)),
  );
}
