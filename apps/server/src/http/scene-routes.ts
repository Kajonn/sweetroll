import { sceneRoutes } from "@sweetroll/contracts";
import type { CharacterServices } from "../features/characters/services.ts";
import {
  type ChangeScene,
  changeScene,
  createScene,
  listCampaignScenes,
  readScene,
} from "../features/scenes/scenes.ts";
import type { CommandMeta } from "../kernel/command.ts";
import type { Principal } from "../kernel/principal.ts";
import { commandResult, splitCommand } from "./commands.ts";
import { lastIdPage } from "./cursors.ts";
import type { Mount } from "./router.ts";

const SCENE = "expectedSceneRevision";

type Call = { principal: Principal; reply: Parameters<typeof commandResult>[0] };

export function registerSceneRoutes(mount: Mount, services: CharacterServices): void {
  mount(sceneRoutes.listScenes, async ({ principal, params, query, reply }) => {
    const listed = await listCampaignScenes(services.pool, principal, params, lastIdPage(query));
    const { items, last } = commandResult(reply, listed);
    return { scenes: items, nextCursor: last?.[0] ?? null };
  });
  mount(sceneRoutes.createScene, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await createScene(services, principal, { ...params, ...input }, meta));
  });
  mount(sceneRoutes.readScene, async ({ principal, params, reply }) =>
    commandResult(reply, await readScene(services.pool, principal, params)),
  );

  const change = async ({ principal, reply }: Call, command: ChangeScene, meta: CommandMeta) =>
    commandResult(reply, await changeScene(services, principal, command, meta));

  mount(sceneRoutes.replaceSceneBackground, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, SCENE);
    return change(call, { command: "background", ...call.params, ...input }, meta);
  });
  mount(sceneRoutes.editSceneFog, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, SCENE);
    return change(call, { command: "fog", ...call.params, ...input }, meta);
  });
  mount(sceneRoutes.placeSceneToken, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, SCENE);
    return change(call, { command: "place", ...call.params, ...input }, meta);
  });
  mount(sceneRoutes.moveSceneToken, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, SCENE);
    return change(call, { command: "move", ...call.params, ...input }, meta);
  });
  mount(sceneRoutes.removeSceneToken, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id, SCENE);
    return change(call, { command: "remove", ...call.params }, meta);
  });
}
