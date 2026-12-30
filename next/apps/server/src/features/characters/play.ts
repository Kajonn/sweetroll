import {
  type DeckState,
  type PreparedResolution,
  type RuntimeIntent,
  type RuntimeResolution,
  sameComposition,
} from "@sweetroll/rules";
import type { PoolClient } from "pg";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  type Rejection,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { characterRights, playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import { type CharacterArt, type CharacterRecord, findCharacter, saveCharacter } from "./records.ts";
import { insertRoll, type RollRecord, writeDeck } from "./roll-records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";
import { openCharacter } from "./sheet.ts";

// Everything a person does on a sheet takes this one path. The rules are read
// before the transaction, the character is locked, the rules work out what
// happens, and the result is saved with its roll, its deck and its activity.

export type Resolved = {
  readonly before: CharacterRecord;
  readonly after: CharacterRecord;
  readonly resolution: RuntimeResolution;
  /** The roll that was made, ready to be saved. */
  readonly roll: RollRecord | null;
};

/** One thing a person can do on a sheet. */
export type Step<Extra, Result> = {
  /** The kind of command, kept with its receipt. */
  readonly kind: string;
  /** What the client asked for; a retry has to send the same. */
  readonly input: Readonly<Record<string, unknown>>;
  /** The ID of whatever this step rolls or shuffles. */
  readonly executionId?: string;
  /** The roll that this step pushes. */
  readonly parentId?: string;
  /** Reads what else the step needs, while the character is locked. Without it the answer is `not_found`. */
  readonly load: (
    tx: PoolClient,
    character: CharacterRecord,
    rules: PreparedResolution,
  ) => Promise<Extra | undefined>;
  readonly intent: (extra: Extra) => RuntimeIntent | Rejection;
  readonly activity: (extra: Extra, resolved: Resolved) => { kind: string; payload: Record<string, unknown> };
  readonly result: (resolved: Resolved) => Result;
};

export const nothingMore = async (): Promise<true> => true;

type Prepared = { readonly rules: PreparedResolution; readonly character: CharacterRecord };
type Aggregate<Extra> = { readonly character: CharacterRecord; readonly extra: Extra };
type Change = Resolved & {
  readonly deck: DeckState | undefined;
  readonly actorId: string;
  readonly at: Date;
};

/** Leaves out the pictures of entries that are gone. */
function artOf(art: CharacterArt, entries: Readonly<Record<string, unknown>>): CharacterArt {
  const kept = Object.entries(art.entries).filter(([entryId]) => Object.hasOwn(entries, entryId));
  return kept.length === Object.keys(art.entries).length
    ? art
    : { ...art, entries: Object.fromEntries(kept) };
}

const ARCHIVED: Rejection = {
  ok: false,
  code: "conflict",
  message: "This character is archived. Recover it first.",
};
export const refuseArchived = (character: CharacterRecord): Rejection | undefined =>
  playable(character) ? undefined : ARCHIVED;

function playFeature<Extra, Result>(
  step: Step<Extra, Result>,
  prepared: Prepared,
  dropped: string[],
): Feature<string, Aggregate<Extra>, Change, Result> {
  return {
    kind: step.kind,
    scope: "characters:write",
    receiptInput: (characterId) => ({ characterId, ...step.input }),
    async load(tx, characterId, principal) {
      const character = await findCharacter(tx, characterId, { lock: true });
      if (character === undefined || !characterRights(principal, character).change) return undefined;
      const extra = await step.load(tx, character, prepared.rules);
      return extra === undefined ? undefined : { character, extra };
    },
    canAccess: (principal, { character }) => characterRights(principal, character).change,
    revision: ({ character }) => character.revision,
    decide({ character: before, extra }, _characterId, { principal, now }) {
      const archived = refuseArchived(before);
      if (archived !== undefined) return archived;
      // The character got other rules after they were read, and with them a new revision.
      if (!sameComposition(before.composition, prepared.character.composition)) {
        return staleRevision(before.revision);
      }
      const intent = step.intent(extra);
      if (!("kind" in intent)) return intent;
      const outcome = prepared.rules({ state: before.state, intent });
      if (!outcome.ok) return refusal(rulesFailure(outcome.error));
      const resolution = outcome.value;
      const { characterId } = before;
      const after: CharacterRecord =
        resolution.changedDefinitionIds.length === 0
          ? before
          : {
              ...before,
              state: resolution.state,
              art: artOf(before.art, resolution.state.entries),
              revision: before.revision + 1,
              updatedAt: now.toISOString(),
            };
      const roll: RollRecord | null = resolution.roll && {
        rollId: step.executionId as string,
        characterId,
        result: resolution.roll,
        pushContext: resolution.pushContext ?? null,
        parentId: step.parentId ?? null,
      };
      const resolved: Resolved = { before, after, resolution, roll };
      const { kind, payload } = step.activity(extra, resolved);
      return {
        ok: true,
        change: { ...resolved, deck: resolution.deck, actorId: principal.userId, at: now },
        result: step.result(resolved),
        activity: [
          {
            kind,
            characterId,
            characterRevision: after.revision,
            ...(roll && { rollId: roll.rollId }),
            audience: { kind: "owner" },
            payload,
          },
        ],
        audit: [{ scopeType: "character", scopeId: characterId, kind, details: payload }],
        topics: [`character:${characterId}`],
      };
    },
    async save(tx, _aggregate, { before, after, roll, deck, actorId, at }) {
      if (after !== before) dropped.push(...(await saveCharacter(tx, before, after)));
      if (roll !== null) await insertRoll(tx, roll, { actorId, at });
      if (deck !== undefined) await writeDeck(tx, before.characterId, deck);
    },
  };
}

/** A refusal by the rules, as a rejection of the command. */
function refusal({ code, message, details }: ReturnType<typeof rulesFailure>): Rejection {
  if (code !== "unprocessable" && code !== "bad_request") throw new Error(`The rules failed: ${message}`);
  return { ok: false, code, message, ...(details !== undefined && { details }) };
}

export async function play<Extra, Result>(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  step: Step<Extra, Result>,
  meta: CommandMeta,
): Promise<CommandResult<Result>> {
  const character = await openCharacter(services.pool, principal, characterId, "change");
  if (character === undefined) return notFound;
  const rules = await services.runtime.prepareResolve({
    versionId: character.composition.systemVersionId,
    extensions: character.composition.extensions,
    entityId: character.entityDefinitionId,
  });
  if (!rules.ok) return rulesFailure(rules.error);
  const dropped: string[] = [];
  const feature = playFeature(step, { rules: rules.value, character }, dropped);
  const outcome = await runCommand(services.kernel, feature, principal, character.characterId, meta);
  if (outcome.ok) await services.assets.release(dropped);
  return outcome;
}
