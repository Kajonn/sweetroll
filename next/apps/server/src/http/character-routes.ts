import {
  characterCompositionRoutes,
  characterEditRoutes,
  characterRollRoutes,
  characterRoutes,
} from "@sweetroll/contracts";
import { listPlayedActivity } from "../features/characters/activity.ts";
import { checkMove, moveCharacter, readOptions } from "../features/characters/composition.ts";
import { createCharacter } from "../features/characters/create.ts";
import { listCreationVersions, readCreationOptions } from "../features/characters/creation.ts";
import {
  applicableRolls,
  characterRules,
  entryTemplates,
  readDecks,
} from "../features/characters/library.ts";
import { listPlayedCharacters } from "../features/characters/played.ts";
import { type FoundCharacter, listOwnCharacters } from "../features/characters/records.ts";
import { campaignOffers } from "../features/campaigns/placing.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { openCharacter, readPlay, readSheet } from "../features/characters/sheet.ts";
import { datasetJson, datasetSummary } from "../features/systems/library.ts";
import type { Principal } from "../kernel/principal.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import { decodeCursor, encodeCursor, timePage } from "./cursors.ts";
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
  const open = async (principal: Principal, characterId: string): Promise<FoundCharacter> =>
    found(await openCharacter(pool, principal, characterId));

  mount(characterRoutes.listCharacters, async ({ principal, query }) => {
    const { items, last } = await listOwnCharacters(pool, principal.userId, timePage(query));
    return { characters: items, nextCursor: encodeCursor(last) };
  });

  mount(characterRollRoutes.listPlayedActivity, async ({ principal: { userId }, query }) => {
    const { items, last } = await listPlayedActivity(pool, userId, timePage(query));
    return { events: items, nextCursor: encodeCursor(last) };
  });

  mount(characterRoutes.readCharacterLibrary, async ({ principal, query }) => {
    const { items, last } = await listPlayedCharacters(pool, principal, query, timePage(query));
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
    const rules = commandResult(reply, await characterRules(services, character));
    return { templates: [...entryTemplates(rules), ...(await campaignOffers(pool, rules, character))] };
  });

  mount(characterRollRoutes.listCharacterDecks, async ({ principal, params, reply }) => {
    const character = await open(principal, params.characterId);
    const rules = commandResult(reply, await characterRules(services, character));
    return { decks: await readDecks(pool, rules, character) };
  });

  mount(characterRollRoutes.listCharacterApplicableRolls, async ({ principal, params }) => {
    const character = await open(principal, params.characterId);
    return { rolls: await applicableRolls(pool, character, principal.userId) };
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
  mount(characterCompositionRoutes.readCharacterCompositionOptions, async ({ principal, params, reply }) =>
    commandResult(reply, await readOptions(services, principal, params.characterId)),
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
