import type { CharacterCommandResult, PushOptions } from "@sweetroll/contracts";
import {
  type DeckContext,
  findProjectedAction,
  type PreparedResolution,
  type PushContext,
} from "@sweetroll/rules";
import type { RollAudienceV1 } from "@sweetroll/rules/documents";
import { type CommandResult, reject } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { narrower } from "../../policy/campaigns.ts";
import { playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import type { Resolved, Step } from "./play.ts";
import type { FoundCharacter } from "./records.ts";
import { findDeck, findRoll, rollJson, type StoredRoll } from "./roll-records.ts";
import { type CharacterServices, rulesFailure } from "./services.ts";
import { openCharacter } from "./sheet.ts";
import { type AgainstOthers, findOpponents } from "./table-rolls.ts";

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

/** Why a character outside a campaign cannot do this, if it cannot. */
function refuseAtHome({ audience, targetCharacterId, respondsTo }: CharacterAction) {
  if (targetCharacterId !== undefined || respondsTo !== undefined) {
    return reject("bad_request", "Only a character in a campaign can roll against another one.");
  }
  if (audience !== undefined && audience !== "owner_only") {
    return reject("bad_request", "Outside a campaign only the owner sees a roll.");
  }
  return undefined;
}

/** What the activity says of an action, by its names on the sheet as it is now. The audit gets no names. */
function acted(
  { actionId, entryId }: Pick<CharacterAction, "actionId" | "entryId">,
  { after, resolution: { projection, changedDefinitionIds } }: Resolved,
  rules: PreparedResolution,
) {
  const details = { actionId, ...(entryId !== undefined && { entryId }), changedDefinitionIds };
  const action = findProjectedAction(projection, actionId, entryId)?.label;
  const entry = entryId === undefined ? undefined : after.state.entries[entryId];
  const payload = {
    ...details,
    ...(action !== undefined && { action }),
    ...(entry !== undefined && { item: rules.entryName(entry) }),
  };
  return { payload, details };
}

type Ground = AgainstOthers & { readonly atHome: boolean; readonly deck?: DeckContext };

export const runAction = (
  action: CharacterAction,
  executionId: string,
): Step<Ground, CharacterCommandResult> => ({
  kind: "character.action",
  input: action,
  roll: {
    id: executionId,
    ties({ atHome, answeredAudience }) {
      // At a table everyone sees a roll, unless whoever makes it shows it to
      // fewer. An answer is never shown to more people than the roll it answers.
      const audience = action.audience ?? (atHome ? "owner_only" : "campaign");
      return {
        audience: answeredAudience === undefined ? audience : narrower(audience, answeredAudience),
      };
    },
  },
  async load(tx, character, { rules, userId }) {
    const atHome = character.placement === null;
    if (atHome && refuseAtHome(action) !== undefined) return { atHome, campaignRoll: {} };
    const others = await findOpponents(tx, character, userId, action);
    if (others === undefined) return undefined;
    const deckId = action.entryId === undefined ? rules.deckIdFor(action.actionId) : null;
    return {
      ...others,
      atHome,
      ...(deckId !== null && { deck: await findDeck(tx, character, deckId) }),
    };
  },
  intent: ({ atHome, deck, campaignRoll }) =>
    (atHome ? refuseAtHome(action) : undefined) ?? {
      kind: "action",
      actionId: action.actionId,
      inputs: { ...action.inputs },
      executionId,
      ...(action.entryId !== undefined && { entryId: action.entryId }),
      ...(Object.keys(campaignRoll).length > 0 && { campaignRoll }),
      ...(deck && { deck }),
    },
  activity: (_extra, resolved, rules) => ({
    kind: "character_action_executed",
    ...acted(action, resolved, rules),
  }),
  result: commandResult,
});

/** A roll that this character made, when the person sees it. */
async function findOwnRoll(
  tx: Queryable,
  character: FoundCharacter,
  userId: string,
  rollId: string,
): Promise<StoredRoll | undefined> {
  const roll = await findRoll(tx, character, userId, rollId);
  return roll?.characterId === character.characterId ? roll : undefined;
}

type PushableRoll = StoredRoll & { readonly pushContext: PushContext };

const pushable = (roll: StoredRoll | undefined): roll is PushableRoll => roll?.pushContext != null;

export const pushRoll = (
  rollId: string,
  executionId: string,
): Step<PushableRoll, CharacterCommandResult> => ({
  kind: "character.push",
  input: { rollId },
  roll: {
    id: executionId,
    ties: (parent) => ({
      audience: parent.result.audience,
      pushes: { parentId: parent.rollId, privateTo: parent.privateTo },
    }),
  },
  async load(tx, character, { userId }) {
    const parent = await findOwnRoll(tx, character, userId, rollId);
    return pushable(parent) ? parent : undefined;
  },
  intent: (parent) =>
    parent.pushed
      ? reject("conflict", "This roll has been pushed. Push the roll that came of it.", {
          pushReason: "parent_consumed",
        })
      : { kind: "push", parent: parent.result, context: parent.pushContext, executionId },
  activity: ({ result: { actionId }, pushContext }, resolved, rules) => ({
    kind: "character_roll_pushed",
    ...acted({ actionId, entryId: pushContext.entry?.entryId }, resolved, rules),
  }),
  result: commandResult,
});

export async function readRoll(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  rollId: string,
): Promise<StoredRoll | undefined> {
  const character = await openCharacter(services.pool, principal, characterId);
  return character && findOwnRoll(services.pool, character, principal.userId, rollId);
}

/** Whether a roll can be pushed now, and which dice roll again. */
export async function readPushOptions(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  rollId: string,
): Promise<CommandResult<PushOptions>> {
  const character = await openCharacter(services.pool, principal, characterId);
  const roll = character && (await findOwnRoll(services.pool, character, principal.userId, rollId));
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
