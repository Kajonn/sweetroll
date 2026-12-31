import {
  type DeckState,
  type PreparedResolution,
  type RuntimeIntent,
  type RuntimeResolution,
  sameComposition,
} from "@sweetroll/rules";
import type { RollAudienceV1 } from "@sweetroll/rules/documents";
import type { PoolClient } from "pg";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  type Rejection,
  reject,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Announcement } from "../../kernel/changes.ts";
import type { Principal } from "../../kernel/principal.ts";
import { characterRights, playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import { characterChanged, characterEvent, decksChanged, rollMade } from "./events.ts";
import {
  type CharacterArt,
  type CharacterRecord,
  type FoundCharacter,
  findCharacter,
  saveCharacter,
} from "./records.ts";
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

/** Who sees the roll of a step, and which roll it pushes. */
export type RollTies = {
  readonly audience: RollAudienceV1;
  readonly pushes?: { readonly parentId: string; readonly privateTo: string };
};

/** One thing a person can do on a sheet. */
export type Step<Extra, Result> = {
  /** The kind of command, kept with its receipt. */
  readonly kind: string;
  /** What the client asked for; a retry has to send the same. */
  readonly input: Readonly<Record<string, unknown>>;
  /** The ID of whatever this step rolls or shuffles, and what a roll is tied to. */
  readonly roll?: { readonly id: string; readonly ties: (extra: Extra) => RollTies };
  /** Reads what else the step needs, while the character is locked. Without it the answer is `not_found`. */
  readonly load: (
    tx: PoolClient,
    character: FoundCharacter,
    context: { readonly rules: PreparedResolution; readonly userId: string },
  ) => Promise<Extra | undefined>;
  readonly intent: (extra: Extra) => RuntimeIntent | Rejection;
  readonly activity: (
    extra: Extra,
    resolved: Resolved,
    rules: PreparedResolution,
  ) => {
    kind: string;
    payload: Record<string, unknown>;
    /** What the audit keeps, when that is not the payload. */
    details?: Record<string, unknown>;
  };
  readonly result: (resolved: Resolved) => Result;
  /** What else is written with the result, unless it cannot be. */
  readonly alsoSave?: (tx: PoolClient, at: Date) => Promise<Rejection | undefined>;
  readonly alsoAnnounce?: readonly Announcement[];
};

export const nothingMore = async (): Promise<true> => true;

type Prepared = { readonly rules: PreparedResolution; readonly character: CharacterRecord };
type Aggregate<Extra> = { readonly character: FoundCharacter; readonly extra: Extra };
type Change = Resolved & {
  readonly deck: DeckState | undefined;
  readonly actorId: string;
  readonly at: Date;
};

/**
 * The pictures of the entries there are. A copy of a campaign's template
 * keeps the art that it came with as its own.
 */
function artOf(art: CharacterArt, entries: CharacterRecord["state"]["entries"]): CharacterArt {
  const kept = Object.entries(art.entries).filter(([entryId]) => Object.hasOwn(entries, entryId));
  const brought = Object.values(entries).flatMap(({ entryId, source, image }) =>
    source?.kind === "campaign" && image !== undefined && !Object.hasOwn(art.entries, entryId)
      ? [[entryId, { revision: 0, image }] as const]
      : [],
  );
  return brought.length === 0 && kept.length === Object.keys(art.entries).length
    ? art
    : { ...art, entries: Object.fromEntries([...kept, ...brought]) };
}

/** Why nothing can be done to a character while its campaign is archived, if it is. */
export const refuseArchivedCampaign = ({ seat }: FoundCharacter): Rejection | undefined =>
  seat?.campaign === "archived"
    ? reject("conflict", "The campaign is archived. Recover it first.")
    : undefined;

/** Why a character cannot be played now, if it cannot. */
export const refuseArchived = (character: FoundCharacter): Rejection | undefined =>
  playable(character)
    ? undefined
    : (refuseArchivedCampaign(character) ??
      reject("conflict", "This character is archived. Recover it first."));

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
      const { userId } = principal;
      const character = await findCharacter(tx, userId, characterId, { lock: true });
      if (character === undefined || !characterRights(principal, character).change) return undefined;
      const extra = await step.load(tx, character, { rules: prepared.rules, userId });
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
      const roll = rollOf(step, extra, resolution, before, principal.userId);
      const resolved: Resolved = { before, after, resolution, roll };
      const { kind, payload, details } = step.activity(extra, resolved, prepared.rules);
      return {
        ok: true,
        change: { ...resolved, deck: resolution.deck, actorId: principal.userId, at: now },
        result: step.result(resolved),
        ...characterEvent(after, kind, payload, {
          ...(roll !== null && { rollId: roll.rollId }),
          ...(details !== undefined && { details }),
        }),
        announce: [
          ...(after === before ? [] : characterChanged(after)),
          ...(roll === null ? [] : rollMade(roll)),
          ...(resolution.deck === undefined ? [] : decksChanged(after)),
          ...(step.alsoAnnounce ?? []),
        ],
      };
    },
    async save(tx, _aggregate, { before, after, roll, deck, actorId, at }) {
      if (after !== before) dropped.push(...(await saveCharacter(tx, before, after)));
      if (roll !== null && !(await insertRoll(tx, roll, { actorId, at }))) {
        return reject("conflict", "You already responded to this roll.");
      }
      if (deck !== undefined) await writeDeck(tx, before, deck);
      return step.alsoSave?.(tx, at);
    },
  };
}

/** The roll that the rules made, as it is saved. */
function rollOf<Extra, Result>(
  { roll }: Step<Extra, Result>,
  extra: Extra,
  resolution: RuntimeResolution,
  { characterId, placement }: CharacterRecord,
  actorId: string,
): RollRecord | null {
  if (resolution.roll === null) return null;
  if (roll === undefined) throw new Error("A step that rolls has to say who sees the roll.");
  const { audience, pushes } = roll.ties(extra);
  return {
    rollId: roll.id,
    characterId,
    campaignId: placement?.campaignId ?? null,
    result: { ...resolution.roll, audience },
    privateTo: pushes?.privateTo ?? actorId,
    pushContext: resolution.pushContext ?? null,
    parentId: pushes?.parentId ?? null,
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
