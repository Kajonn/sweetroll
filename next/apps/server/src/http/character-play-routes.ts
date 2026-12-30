import { randomUUID } from "node:crypto";
import { characterEditRoutes, characterRollRoutes, characterRoutes } from "@sweetroll/contracts";
import { placeTemplate } from "../features/campaigns/placing.ts";
import { listActivity } from "../features/characters/activity.ts";
import { applyRoll, editSheet } from "../features/characters/edits.ts";
import {
  duplicateCharacter,
  exportCharacter,
  manageCharacter,
  transferCharacter,
} from "../features/characters/manage.ts";
import { play, type Step } from "../features/characters/play.ts";
import { rollJson } from "../features/characters/roll-records.ts";
import { pushRoll, readPushOptions, readRoll, runAction } from "../features/characters/rolls.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { openCharacter } from "../features/characters/sheet.ts";
import { readRollOptions } from "../features/characters/table-rolls.ts";
import { type CommandMeta, runCommand } from "../kernel/command.ts";
import type { Principal } from "../kernel/principal.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import { encodeCursor, timePage } from "./cursors.ts";
import { HttpError } from "./errors.ts";
import type { Mount } from "./router.ts";

type Call = {
  principal: Principal;
  params: { characterId: string };
  reply: Parameters<typeof commandResult>[0];
};

export function registerCharacterPlayRoutes(mount: Mount, services: CharacterServices): void {
  const run = async <Extra, Result>(call: Call, step: Step<Extra, Result>, meta: CommandMeta) =>
    commandResult(call.reply, await play(services, call.principal, call.params.characterId, step, meta));

  registerEditRoutes(mount, run);
  registerRollRoutes(mount, services, run);
  registerManagementRoutes(mount, services);
}

type Run = <Extra, Result>(call: Call, step: Step<Extra, Result>, meta: CommandMeta) => Promise<Result>;

function registerEditRoutes(mount: Mount, run: Run): void {
  mount(characterEditRoutes.setCharacterField, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "set", fieldId: call.params.fieldId, value: input.value }), meta);
  });

  mount(characterEditRoutes.bumpCharacterResource, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "bump", resourceId: call.params.resourceId, ...input }), meta);
  });

  mount(characterEditRoutes.adjustCharacterResource, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "adjust", resourceId: call.params.resourceId, ...input }), meta);
  });

  mount(characterEditRoutes.setCharacterResource, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "setResource", resourceId: call.params.resourceId, ...input }), meta);
  });

  mount(characterEditRoutes.applyRollToCharacterResource, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, applyRoll({ resourceId: call.params.resourceId, ...input }), meta);
  });

  mount(characterEditRoutes.addCharacterEntry, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    const { values = {}, ...entry } = input;
    if (entry.source?.kind === "campaign") {
      if (entry.templateId !== null || Object.keys(values).length > 0 || entry.quantity !== undefined) {
        const message = "A campaign's template is placed as it is. Change the copy afterwards.";
        throw new HttpError("bad_request", message);
      }
      const { entryId, slotId, source } = entry;
      return run(call, placeTemplate(source, { entryId, slotId }), meta);
    }
    return run(call, editSheet({ kind: "addEntry", entry: { ...entry, values } }), meta);
  });

  mount(characterEditRoutes.updateCharacterEntry, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "updateEntry", entryId: call.params.entryId, ...input }), meta);
  });

  mount(characterEditRoutes.removeCharacterEntry, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id);
    return run(call, editSheet({ kind: "removeEntry", entryId: call.params.entryId }), meta);
  });
}

function registerRollRoutes(mount: Mount, services: CharacterServices, run: Run): void {
  mount(characterRollRoutes.executeCharacterAction, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id);
    return run(call, runAction({ actionId: call.params.actionId, ...input }, randomUUID()), meta);
  });

  mount(characterRollRoutes.pushCharacterRoll, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id);
    return run(call, pushRoll(call.params.rollId, randomUUID()), meta);
  });

  mount(characterRollRoutes.readCharacterRoll, async ({ principal, params }) =>
    rollJson(found(await readRoll(services, principal, params.characterId, params.rollId))),
  );

  mount(characterRollRoutes.listCharacterRollOptions, async ({ principal, params, query, reply }) =>
    commandResult(
      reply,
      await readRollOptions(services, principal, params.characterId, { actionId: params.actionId, ...query }),
    ),
  );

  mount(characterRollRoutes.readRollPushOptions, async ({ principal, params, reply }) =>
    commandResult(reply, await readPushOptions(services, principal, params.characterId, params.rollId)),
  );

  mount(characterRollRoutes.listCharacterActivity, async ({ principal, params, query }) => {
    const character = found(await openCharacter(services.pool, principal, params.characterId));
    const { items, last } = await listActivity(services.pool, character, principal.userId, timePage(query));
    return { events: items, nextCursor: encodeCursor(last) };
  });
}

function registerManagementRoutes(mount: Mount, services: CharacterServices): void {
  const { kernel } = services;

  mount(characterRoutes.manageCharacter, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const command = { ...params, ...input };
    const outcome = await runCommand(kernel, manageCharacter, principal, command, meta);
    return { ...commandResult(reply, outcome), roll: null, nominal: null };
  });

  mount(characterRoutes.duplicateCharacter, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id);
    return commandResult(reply, await duplicateCharacter(services, principal, params.characterId, meta));
  });

  mount(characterRoutes.transferCharacter, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const command = { ...params, ...input };
    return commandResult(reply, await runCommand(kernel, transferCharacter, principal, command, meta));
  });

  mount(characterRoutes.exportCharacter, async ({ principal, params, request, reply }) =>
    commandResult(reply, await exportCharacter(services, principal, params.characterId, request.id)),
  );
}
