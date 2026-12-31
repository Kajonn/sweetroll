import type { CharacterPlay, CharacterSheet, ImageState } from "@sweetroll/contracts";
import type { RuntimeResolution } from "@sweetroll/rules";
import type { CharacterViewV1 } from "@sweetroll/rules/documents";
import type { CommandResult } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type CharacterRights, characterRights, playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import { applicableRolls, characterRules, readDecks, readNames } from "./library.ts";
import { type CharacterRecord, type FoundCharacter, findCharacter } from "./records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";

// Reading a character. What the rules derive is worked out on every read and
// never stored.

/** The character, when the person has this right to it. */
export async function openCharacter(
  tx: Queryable,
  principal: Principal,
  characterId: string,
  right: keyof CharacterRights = "read",
): Promise<FoundCharacter | undefined> {
  const character = await findCharacter(tx, principal.userId, characterId);
  return character && characterRights(principal, character)[right] ? character : undefined;
}

export async function observe(
  services: CharacterServices,
  character: CharacterRecord,
): Promise<CommandResult<RuntimeResolution>> {
  const { composition, entityDefinitionId, state } = character;
  const resolved = await services.runtime.resolve({
    versionId: composition.systemVersionId,
    extensions: composition.extensions,
    entityId: entityDefinitionId,
    state,
    intent: { kind: "observe" },
  });
  return resolved.ok ? { ok: true, replayed: false, result: resolved.value } : rulesFailure(resolved.error);
}

/** The computed fields of each entry, which the rules give with the slot that shows it. */
function derivedEntryValues(view: CharacterViewV1): Map<string, CharacterSheet["derivedValues"]> {
  const elements = view.sheets.flatMap((sheet) => sheet.sections.flatMap((section) => section.elements));
  return new Map(
    elements
      .flatMap((element) => (element.kind === "slot" ? element.entries : []))
      .flatMap(({ entryId, derived }) =>
        derived === undefined
          ? []
          : [[entryId, Object.fromEntries(derived.map(({ id, value }) => [id, value]))]],
      ),
  );
}

export function sheetJson(character: CharacterRecord, resolved: RuntimeResolution): CharacterSheet {
  const { composition } = character;
  // The rules give the stored values back in the order in which they define the fields.
  const { state } = resolved;
  const derived = derivedEntryValues(resolved.projection);
  return {
    characterId: character.characterId,
    name: character.name,
    systemVersionId: composition.systemVersionId,
    entityDefinitionId: character.entityDefinitionId,
    revision: character.revision,
    lifecycle: character.lifecycle,
    createdAt: character.createdAt,
    updatedAt: character.updatedAt,
    ownerId: character.ownerId,
    campaign: character.placement && {
      campaignId: character.placement.campaignId,
      controllers: [...character.placement.controllers],
      placementGeneration: character.placementGeneration,
      returnOwnerId: character.placement.returnOwnerId,
    },
    extensions: composition.extensions,
    values: state.values,
    entries: Object.values(state.entries).map((entry) => {
      const { image: _image, snapshot: _snapshot, values, ...shown } = entry;
      const derivedValues = derived.get(entry.entryId);
      return {
        ...shown,
        values: values as CharacterSheet["values"],
        ...(derivedValues && { derivedValues }),
      };
    }),
    derivedValues: resolved.derivedValues,
    validations: resolved.validations,
  };
}

export async function readSheet(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
): Promise<CommandResult<CharacterSheet>> {
  const character = await openCharacter(services.pool, principal, characterId);
  if (character === undefined) return notFound;
  const observed = await observe(services, character);
  return observed.ok ? { ...observed, result: sheetJson(character, observed.result) } : observed;
}

/** The picture an entry shows: its own, or the one its template had when it was added. */
export function entryImage({ art, state }: CharacterRecord, entryId: string): ImageState | undefined {
  const entry = Object.hasOwn(state.entries, entryId) ? state.entries[entryId] : undefined;
  return entry && (art.entries[entryId] ?? { revision: 0, image: entry.image ?? null });
}

type PlayOfOne = Omit<CharacterPlay, "rules" | "campaignName" | "decks" | "applicableRolls">;

/** What the sheet shows of the character itself. The rest is the same for everyone at its table. */
export async function playJson(
  services: CharacterServices,
  principal: Principal,
  character: FoundCharacter,
): Promise<CommandResult<PlayOfOne>> {
  const observed = await observe(services, character);
  if (!observed.ok) return observed;
  const { portrait } = character.art;
  const { manage, own } = characterRights(principal, character);
  return {
    ok: true,
    replayed: false,
    result: {
      character: sheetJson(character, observed.result),
      view: observed.result.projection,
      playable: playable(character),
      rights: { manage, own },
      portrait: { revision: portrait.revision, portrait: portrait.image },
      entryImages: Object.keys(character.state.entries).flatMap((entryId) => {
        const shown = entryImage(character, entryId);
        return shown === undefined || (shown.revision === 0 && shown.image === null)
          ? []
          : [{ entryId, ...shown }];
      }),
    },
  };
}

/** Everything a client needs to draw the sheet, in one read. */
export async function readPlay(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
): Promise<CommandResult<CharacterPlay>> {
  const { pool } = services;
  const character = await openCharacter(pool, principal, characterId);
  if (character === undefined) return notFound;
  const [play, rules, rolls, names] = await Promise.all([
    playJson(services, principal, character),
    characterRules(services, character),
    applicableRolls(pool, character, principal.userId),
    readNames(pool, character),
  ]);
  if (!play.ok) return play;
  if (!rules.ok) return rules;
  const decks = await readDecks(pool, rules.result, character);
  return { ...play, result: { ...play.result, ...names, decks, applicableRolls: rolls } };
}
