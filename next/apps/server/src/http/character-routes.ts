import {
  characterCompositionRoutes,
  characterEditRoutes,
  characterRollRoutes,
  characterRoutes,
} from "@sweetroll/contracts";
import { checkMove, moveCharacter, readOptions } from "../features/characters/composition.ts";
import { createCharacter } from "../features/characters/create.ts";
import { listCreationVersions, readCreationOptions } from "../features/characters/creation.ts";
import {
  applicableRolls,
  characterRules,
  entryTemplates,
  readDecks,
} from "../features/characters/library.ts";
import { type CharacterRecord, listOwnCharacters } from "../features/characters/records.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { openCharacter, readPlay, readSheet } from "../features/characters/sheet.ts";
import { datasetJson, datasetSummary } from "../features/systems/library.ts";
import type { Principal } from "../kernel/principal.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import { decodeCursor, encodeCursor } from "./cursors.ts";
import type { Mount } from "./router.ts";

const DEFAULT_PAGE = 25;

export function registerCharacterRoutes(mount: Mount, services: CharacterServices): void {
  registerCreationRoutes(mount, services);
  registerReadRoutes(mount, services);
  registerCompositionRoutes(mount, services);
}

function registerCreationRoutes(mount: Mount, services: CharacterServices): void {
  mount(characterRoutes.listCharacterCreationVersions, async ({ principal, query }) => {
    const { limit = DEFAULT_PAGE, cursor, ...filter } = query;
    const page = { limit, after: decodeCursor(cursor, ["text", "time", "uuid"]) };
    const { items, last } = await listCreationVersions(services.pool, principal, filter, page);
    return { versions: items, nextCursor: encodeCursor(last) };
  });

  mount(characterRoutes.getCharacterCreationOptions, async ({ principal, query, reply }) =>
    commandResult(reply, await readCreationOptions(services, principal, query.systemVersionId)),
  );

  mount(characterRoutes.createCharacter, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await createCharacter(services, principal, input, meta));
  });
}

function registerReadRoutes(mount: Mount, services: CharacterServices): void {
  const { pool } = services;
  const open = async (principal: Principal, characterId: string): Promise<CharacterRecord> =>
    found(await openCharacter(pool, principal, characterId));

  mount(characterRoutes.listCharacters, async ({ principal, query }) => {
    const page = { limit: query.limit ?? DEFAULT_PAGE, after: decodeCursor(query.cursor, ["time", "uuid"]) };
    const { items, last } = await listOwnCharacters(pool, principal.userId, page);
    return { characters: items, nextCursor: encodeCursor(last) };
  });

  mount(characterRoutes.readCharacter, async ({ principal, params, reply }) =>
    commandResult(reply, await readSheet(services, principal, params.characterId)),
  );

  mount(characterRollRoutes.playCharacter, async ({ principal, params, reply }) =>
    commandResult(reply, await readPlay(services, principal, params.characterId)),
  );

  mount(characterEditRoutes.listCharacterEntryTemplates, async ({ principal, params, reply }) => {
    const character = await open(principal, params.characterId);
    return { templates: entryTemplates(commandResult(reply, await characterRules(services, character))) };
  });

  mount(characterRollRoutes.listCharacterDecks, async ({ principal, params, reply }) => {
    const character = await open(principal, params.characterId);
    const rules = commandResult(reply, await characterRules(services, character));
    return { decks: await readDecks(pool, rules, character.characterId) };
  });

  mount(characterRollRoutes.listCharacterApplicableRolls, async ({ principal, params }) => {
    const { characterId } = await open(principal, params.characterId);
    return { rolls: await applicableRolls(pool, characterId) };
  });

  mount(characterRoutes.listCharacterReferenceData, async ({ principal, params, reply }) => {
    const character = await open(principal, params.characterId);
    const { referenceData } = commandResult(reply, await characterRules(services, character));
    return { datasets: referenceData.map(datasetSummary) };
  });

  mount(characterRoutes.readCharacterReferenceDataset, async ({ principal, params, reply }) => {
    const character = await open(principal, params.characterId);
    const { referenceData } = commandResult(reply, await characterRules(services, character));
    return { dataset: datasetJson(found(referenceData.find(({ id }) => id === params.datasetId))) };
  });
}

function registerCompositionRoutes(mount: Mount, services: CharacterServices): void {
  mount(characterCompositionRoutes.readCharacterCompositionOptions, async ({ principal, params }) =>
    found(await readOptions(services, principal, params.characterId)),
  );

  mount(characterCompositionRoutes.checkCharacterComposition, async ({ principal, params, body, reply }) =>
    commandResult(reply, await checkMove(services, principal, params.characterId, body.target)),
  );

  mount(
    characterCompositionRoutes.changeCharacterComposition,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id);
      return commandResult(reply, await moveCharacter(services, principal, { ...params, ...input }, meta));
    },
  );
}
