import type { CharacterCommandResult, PushOptions } from "@sweetroll/contracts";
import type { DeckContext, PushContext } from "@sweetroll/rules";
import type { RollAudienceV1 } from "@sweetroll/rules/documents";
import type { CommandResult, Rejection } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import type { Resolved, Step } from "./play.ts";
import { findDeck, findRoll, rollJson, type StoredRoll } from "./roll-records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";
import { openCharacter } from "./sheet.ts";

// Actions and pushes. The server makes every roll; the dice follow from the
// roll's ID, which is made here and saved with the result.

export type CharacterAction = {
  readonly actionId: string;
  readonly entryId?: string | undefined;
  readonly inputs?: Readonly<Record<string, unknown>> | undefined;
  readonly audience?: RollAudienceV1 | undefined;
  readonly targetCharacterId?: string | undefined;
  readonly respondsTo?: string | undefined;
};

const commandResult = ({ after, resolution, roll }: Resolved): CharacterCommandResult => ({
  characterId: after.characterId,
  revision: after.revision,
  roll: roll && rollJson(roll),
  nominal: resolution.nominal,
});

const badRequest = (message: string): Rejection => ({ ok: false, code: "bad_request", message });

/** Why a character outside a campaign cannot do this, if it cannot. */
function refuseOutsideCampaign({ audience, targetCharacterId, respondsTo }: CharacterAction) {
  if (targetCharacterId !== undefined || respondsTo !== undefined) {
    return badRequest("Only a character in a campaign can roll against another one.");
  }
  if (audience !== undefined && audience !== "owner_only") {
    return badRequest("Outside a campaign only the owner sees a roll.");
  }
  return undefined;
}

export const runAction = (
  action: CharacterAction,
  executionId: string,
): Step<{ deck?: DeckContext }, CharacterCommandResult> => ({
  kind: "character.action",
  input: action,
  executionId,
  async load(tx, { characterId }, rules) {
    const deckId = action.entryId === undefined ? rules.deckIdFor(action.actionId) : null;
    return deckId === null ? {} : { deck: await findDeck(tx, characterId, deckId) };
  },
  intent: ({ deck }) =>
    refuseOutsideCampaign(action) ?? {
      kind: "action",
      actionId: action.actionId,
      inputs: { ...action.inputs },
      executionId,
      ...(action.entryId !== undefined && { entryId: action.entryId }),
      ...(deck && { deck }),
    },
  activity: (_extra, { resolution: { changedDefinitionIds } }) => ({
    kind: "character_action_executed",
    payload: { actionId: action.actionId, changedDefinitionIds },
  }),
  result: commandResult,
});

type PushableRoll = StoredRoll & { readonly pushContext: PushContext };

const pushable = (roll: StoredRoll | undefined): roll is PushableRoll => roll?.pushContext != null;

export const pushRoll = (
  rollId: string,
  executionId: string,
): Step<PushableRoll, CharacterCommandResult> => ({
  kind: "character.push",
  input: { rollId },
  executionId,
  parentId: rollId,
  async load(tx, { characterId }) {
    const parent = await findRoll(tx, characterId, rollId);
    return pushable(parent) ? parent : undefined;
  },
  intent: (parent) =>
    parent.pushed
      ? {
          ok: false,
          code: "conflict",
          message: "This roll has been pushed. Push the roll that came of it.",
          details: { pushReason: "parent_consumed" },
        }
      : { kind: "push", parent: parent.result, context: parent.pushContext, executionId },
  activity: () => ({ kind: "character_roll_pushed", payload: {} }),
  result: commandResult,
});

export async function readRoll(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  rollId: string,
): Promise<StoredRoll | undefined> {
  const character = await openCharacter(services.pool, principal, characterId);
  return character && findRoll(services.pool, characterId, rollId);
}

/** Whether a roll can be pushed now, and which dice roll again. */
export async function readPushOptions(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  rollId: string,
): Promise<CommandResult<PushOptions>> {
  const character = await openCharacter(services.pool, principal, characterId);
  const roll = character && (await findRoll(services.pool, characterId, rollId));
  if (character === undefined || !pushable(roll)) return notFound;
  const { composition, entityDefinitionId, state, revision } = character;
  const rules = await services.runtime.prepareResolve({
    versionId: composition.systemVersionId,
    extensions: composition.extensions,
    entityId: entityDefinitionId,
  });
  if (!rules.ok) return rulesFailure(rules.error);
  const options = rules.value.pushOptions({ state, parent: roll.result, context: roll.pushContext });
  if (!options.ok) return rulesFailure(options.error);
  const reason = roll.pushed ? "parent_consumed" : playable(character) ? options.value.reason : "archived";
  return {
    ok: true,
    replayed: false,
    result: {
      ...options.value,
      revision,
      canPush: reason === null,
      reason,
      eligibleDiceIds: reason === null ? options.value.eligibleDiceIds : [],
    },
  };
}
