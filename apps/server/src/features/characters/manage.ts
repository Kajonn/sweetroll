import { randomUUID } from "node:crypto";
import type { CharacterExport, CharacterMutation, ImageState } from "@sweetroll/contracts";
import {
  type CommandMeta,
  type CommandResult,
  type Decision,
  type Feature,
  type Rejection,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { characterRights } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import { characterChanged, characterEvent } from "./events.ts";
import { characterRules } from "./library.ts";
import { refuseArchived, refuseArchivedCampaign } from "./play.ts";
import {
  type CharacterRecord,
  type FoundCharacter,
  findCharacter,
  insertCharacter,
  saveCharacter,
} from "./records.ts";
import type { CharacterServices } from "./services.ts";
import { openCharacter } from "./sheet.ts";

// What a person does with a character as a whole. None of it asks the rules.

type OnCharacter = { readonly characterId: string };

/** Loads the character of a command and checks that the person may change it. */
const locked = {
  scope: "characters:write",
  load: (tx, { characterId }, principal) => findCharacter(tx, principal.userId, characterId, { lock: true }),
  canAccess: (principal, character) => characterRights(principal, character).change,
  revision: (character) => character.revision,
} satisfies Partial<Feature<OnCharacter, FoundCharacter, unknown, unknown>>;

/** What a campaign's character is refused that only an owner can do. */
export const refuseNotOwned = (principal: Principal, character: FoundCharacter): Rejection | undefined =>
  characterRights(principal, character).own
    ? undefined
    : reject("forbidden", "This character belongs to a campaign. Only a character of your own can do this.");

/** The next revision of a character, with the activity and audit entry of what was done to it. */
function changed(
  { seat: _seat, ...character }: FoundCharacter,
  change: Partial<CharacterRecord>,
  now: Date,
  kind: string,
  payload: Record<string, unknown> = {},
): Decision<CharacterRecord, CharacterMutation> {
  const revision = character.revision + 1;
  const next = { ...character, ...change, revision, updatedAt: now.toISOString() };
  return {
    ok: true,
    change: next,
    result: { characterId: next.characterId, revision },
    ...characterEvent(next, kind, payload),
    announce: characterChanged(next, { before: character }),
  };
}

export type ManageCharacter = OnCharacter &
  (
    | { readonly command: "rename"; readonly name: string }
    | { readonly command: "archive" }
    | { readonly command: "recover" }
  );

export const manageCharacter: Feature<ManageCharacter, FoundCharacter, CharacterRecord, CharacterMutation> = {
  ...locked,
  kind: "character.manage",
  decide(character, command, { principal, now }) {
    if (command.command !== "rename" && !characterRights(principal, character).manage) {
      return reject("forbidden", "Only a GM archives and recovers a campaign's character.");
    }
    const closed = refuseArchivedCampaign(character);
    if (closed !== undefined) return closed;
    switch (command.command) {
      case "rename": {
        const name = command.name.trim();
        return changed(character, { name }, now, "character_renamed", { name });
      }
      case "archive":
        return changed(character, { lifecycle: "archived" }, now, "character_archived");
      case "recover":
        return changed(character, { lifecycle: "active" }, now, "character_recovered");
    }
  },
  async save(tx, before, after) {
    await saveCharacter(tx, before, after);
  },
};

export type TransferCharacter = OnCharacter & { readonly toUserId: string };

export const transferCharacter: Feature<
  TransferCharacter,
  FoundCharacter,
  CharacterRecord,
  CharacterMutation
> = {
  ...locked,
  kind: "character.transfer",
  decide: (character, { toUserId }, { principal, now }) =>
    refuseNotOwned(principal, character) ??
    changed(character, { ownerId: toUserId.toLowerCase() }, now, "character_ownership_transferred"),
  async save(tx, before, after) {
    const { rowCount } = await tx.query(
      "SELECT 1 FROM users WHERE id = $1 AND status = 'active' FOR KEY SHARE",
      [after.ownerId],
    );
    if (rowCount === 0) {
      return { ok: false, code: "unprocessable", message: "There is no such account to hand it to." };
    }
    await saveCharacter(tx, before, after);
  },
};

type CopyCharacter = OnCharacter & { readonly copyId: string };

/** The first picture of a copy, when the original shows one of its own. */
const copied = ({ image }: ImageState): ImageState => ({ revision: image === null ? 0 : 1, image });

const copyFeature: Feature<CopyCharacter, FoundCharacter, CharacterRecord, CharacterMutation> = {
  ...locked,
  kind: "character.duplicate",
  receiptInput: ({ characterId }) => ({ characterId }),
  decide({ seat, ...original }, { copyId }, { principal, now }) {
    const refused = refuseNotOwned(principal, { seat, ...original }) ?? refuseArchived({ seat, ...original });
    if (refused !== undefined) return refused;
    const time = now.toISOString();
    const copy: CharacterRecord = {
      ...original,
      characterId: copyId,
      ownerId: principal.userId,
      placementGeneration: 0,
      previousComposition: null,
      art: {
        portrait: copied(original.art.portrait),
        // An entry whose picture was taken away stays without one.
        entries: Object.fromEntries(
          Object.entries(original.art.entries).map(([id, { image }]) => [id, { revision: 1, image }]),
        ),
      },
      revision: 1,
      createdAt: time,
      updatedAt: time,
    };
    return {
      ok: true,
      change: copy,
      result: { characterId: copyId, revision: 1 },
      ...characterEvent(
        copy,
        "character_duplicated",
        {},
        { details: { sourceCharacterId: original.characterId } },
      ),
    };
  },
  save: (tx, _original, copy) => insertCharacter(tx, copy),
};

export const duplicateCharacter = (
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  meta: CommandMeta,
): Promise<CommandResult<CharacterMutation>> =>
  runCommand(services.kernel, copyFeature, principal, { characterId, copyId: randomUUID() }, meta);

/** The character as a portable document: its sheet, without its people, history or pictures. */
const exportFeature = (
  packageChecksum: string,
): Feature<OnCharacter, FoundCharacter, null, CharacterExport> => ({
  kind: "character.export",
  scope: "characters:read",
  idempotency: "optional",
  load: (tx, { characterId }, principal) => findCharacter(tx, principal.userId, characterId),
  canAccess: (principal, character) => characterRights(principal, character).read,
  decide({ composition, ...character }) {
    const { characterId } = character;
    return {
      ok: true,
      change: null,
      result: {
        schemaVersion: "1.0",
        mediaType: "application/vnd.sweetroll.character+json;version=1",
        characterId,
        name: character.name,
        entityDefinitionId: character.entityDefinitionId,
        lifecycle: character.lifecycle,
        createdAt: character.createdAt,
        updatedAt: character.updatedAt,
        systemVersionId: composition.systemVersionId,
        ...(composition.extensions.length > 0 && { extensions: composition.extensions }),
        packageChecksum,
        revision: character.revision,
        state: character.state,
      },
      audit: [{ scopeType: "character", scopeId: characterId, kind: "character_exported" }],
    };
  },
  save: async () => {},
});

export async function exportCharacter(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  requestId: string,
): Promise<CommandResult<CharacterExport>> {
  const character = await openCharacter(services.pool, principal, characterId);
  if (character === undefined) return notFound;
  const rules = await characterRules(services, character);
  if (!rules.ok) return rules;
  const feature = exportFeature(rules.result.integrity.checksum);
  return runCommand(services.kernel, feature, principal, { characterId }, { requestId });
}
