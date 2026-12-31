import type { RollOptions } from "@sweetroll/contracts";
import { type CampaignRollContext, findProjectedAction, targetEntityIds } from "@sweetroll/rules";
import type { CharacterStateV1, RollAudienceV1 } from "@sweetroll/rules/documents";
import type { CommandResult } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { playable } from "../../policy/characters.ts";
import { notFound } from "../systems/services.ts";
import type { FoundCharacter } from "./records.ts";
import { findRoll, rollsSeen } from "./roll-records.ts";
import type { CharacterServices } from "./services.ts";
import { observe, openCharacter } from "./sheet.ts";

// Rolls against someone else at the table: at a character of the same
// campaign, or in answer to a roll that was made there.

const MAX_TARGETS = 100;
const MAX_ROLLS = 50;

/** What a roll is made against, and who saw the roll it answers. */
export type AgainstOthers = {
  readonly campaignRoll: CampaignRollContext;
  readonly answeredAudience?: RollAudienceV1;
};

/** Finds the target and the roll to answer. `undefined` when either is not there for this person. */
export async function findOpponents(
  tx: Queryable,
  character: FoundCharacter,
  userId: string,
  wanted: { readonly targetCharacterId?: string | undefined; readonly respondsTo?: string | undefined },
): Promise<AgainstOthers | undefined> {
  const campaignRoll: CampaignRollContext = {};
  if (wanted.targetCharacterId !== undefined) {
    const { rows } = await tx.query<{ id: string; entity_id: string; state: CharacterStateV1 }>(
      `SELECT id, entity_id, state FROM characters
       WHERE id = $1 AND campaign_id = $2 AND lifecycle = 'active'`,
      [wanted.targetCharacterId, character.placement?.campaignId ?? null],
    );
    const row = rows[0];
    if (row === undefined) return undefined;
    campaignRoll.target = { characterId: row.id, entityId: row.entity_id, state: row.state };
  }
  if (wanted.respondsTo === undefined) return { campaignRoll };
  const roll = await findRoll(tx, character, userId, wanted.respondsTo);
  if (roll === undefined) return undefined;
  campaignRoll.opposed = { rollId: roll.rollId, total: roll.result.total };
  return { campaignRoll, answeredAudience: roll.result.audience };
}

/** Whom an action can be aimed at, and the rolls it can answer that this person has not answered yet. */
export async function readRollOptions(
  services: CharacterServices,
  principal: Principal,
  characterId: string,
  { actionId, entryId }: { readonly actionId: string; readonly entryId?: string | undefined },
): Promise<CommandResult<RollOptions>> {
  const { userId } = principal;
  const character = await openCharacter(services.pool, principal, characterId);
  if (character === undefined || character.placement === null || !playable(character)) return notFound;
  const observed = await observe(services, character);
  if (!observed.ok) return observed;
  const action = findProjectedAction(observed.result.projection, actionId, entryId);
  if (action?.kind !== "action" || (action.target === undefined && action.respondsTo !== true)) {
    return notFound;
  }
  const [targets, rolls] = await Promise.all([
    action.target === undefined
      ? []
      : listTargets(services.pool, character.placement.campaignId, targetEntityIds(action.target)),
    action.respondsTo === true ? listOpenRolls(services.pool, character, userId) : [],
  ]);
  return { ok: true, replayed: false, result: { targets, rolls } };
}

async function listTargets(tx: Queryable, campaignId: string, entityIds: readonly string[]) {
  const { rows } = await tx.query<{ id: string; name: string }>(
    `SELECT id, name FROM characters
     WHERE campaign_id = $1 AND entity_id = ANY($2) AND lifecycle = 'active'
     ORDER BY name, id LIMIT $3`,
    [campaignId, entityIds, MAX_TARGETS],
  );
  return rows.map(({ id, name }) => ({ characterId: id, name }));
}

async function listOpenRolls(tx: Queryable, character: FoundCharacter, userId: string) {
  const { sql, params } = rollsSeen(character, userId);
  const next = (offset: number) => `$${params.length + offset}`;
  const { rows } = await tx.query<{ id: string; output: string }>(
    `SELECT r.id, r.result->>'output' AS output FROM rolls r
     WHERE ${sql} AND NOT EXISTS (
       SELECT 1 FROM rolls answer
       WHERE answer.responds_to = r.id AND answer.actor_id = ${next(1)} AND answer.parent_id IS NULL)
     ORDER BY r.created_at DESC, r.id DESC LIMIT ${next(2)}`,
    [...params, userId, MAX_ROLLS],
  );
  return rows.map(({ id, output }) => ({ rollId: id, output }));
}
