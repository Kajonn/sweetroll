import type { MemberRole, Roll } from "@sweetroll/contracts";
import type { DeckContext, DeckState, PushContext } from "@sweetroll/rules";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import type { Queryable } from "../../platform/database.ts";
import { reachOf } from "../../policy/campaigns.ts";
import { type Condition, inReach } from "../../policy/reach-sql.ts";
import type { CharacterRecord, FoundCharacter } from "./records.ts";

// Saved rolls and decks. A roll never changes once it is written. It belongs
// to where it was made: a campaign keeps the rolls of a character that leaves,
// and what was rolled at home stays with the character's owner.

export type RollRecord = {
  readonly rollId: string;
  readonly characterId: string;
  /** The campaign it was made in; null at home. */
  readonly campaignId: string | null;
  readonly result: RollResultV1;
  /** Who sees it whatever its audience: who made it, or made the roll that it pushes. */
  readonly privateTo: string;
  /** Null when the roll's action allows no pushes. */
  readonly pushContext: PushContext | null;
  /** The roll that this one pushed. */
  readonly parentId: string | null;
};

/** A saved roll, and whether it has been pushed. */
export type StoredRoll = RollRecord & { readonly pushed: boolean };

export const rollJson = ({ rollId, result }: Pick<RollRecord, "rollId" | "result">): Roll => ({
  rollId,
  ...result,
});

/** Of a campaign's rolls `r`, those that a member sees. */
export const tableRollsSeen = (role: MemberRole, userId: string, first: number): Condition =>
  inReach(reachOf("roll", role), userId, { audience: "r.audience", own: "r.private_to" }, first);

/**
 * The rolls `r` that a person sees where this character is: at home the
 * character's own, in a campaign those of everyone that are shown to them.
 */
export function rollsSeen({ characterId, placement, seat }: FoundCharacter, userId: string): Condition {
  if (placement === null)
    return { sql: "r.campaign_id IS NULL AND r.character_id = $1", params: [characterId] };
  if (seat === null || seat.role === null) return { sql: "false", params: [] };
  const shown = tableRollsSeen(seat.role, userId, 2);
  return { sql: `r.campaign_id = $1 AND ${shown.sql}`, params: [placement.campaignId, ...shown.params] };
}

/** A roll that the person sees from this character. In a campaign it can be another character's. */
export async function findRoll(
  tx: Queryable,
  character: FoundCharacter,
  userId: string,
  rollId: string,
): Promise<StoredRoll | undefined> {
  const { sql, params } = rollsSeen(character, userId);
  const { rows } = await tx.query<{
    id: string;
    character_id: string;
    result: RollResultV1;
    push_context: PushContext | null;
    parent_id: string | null;
    private_to: string;
    pushed: boolean;
  }>(
    `SELECT r.id, r.character_id, r.result, r.push_context, r.parent_id, r.private_to,
            EXISTS (SELECT 1 FROM rolls child WHERE child.parent_id = r.id) AS pushed
     FROM rolls r WHERE ${sql} AND r.id = $${params.length + 1}`,
    [...params, rollId],
  );
  const row = rows[0];
  return (
    row && {
      rollId: row.id,
      characterId: row.character_id,
      campaignId: character.placement?.campaignId ?? null,
      result: row.result,
      privateTo: row.private_to,
      pushContext: row.push_context,
      parentId: row.parent_id,
      pushed: row.pushed,
    }
  );
}

/** Writes a roll. False when the person has responded to the same roll before. */
export async function insertRoll(
  tx: Queryable,
  roll: RollRecord,
  by: { readonly actorId: string; readonly at: Date },
): Promise<boolean> {
  const { rowCount } = await tx.query(
    `INSERT INTO rolls (id, character_id, campaign_id, actor_id, audience, private_to, parent_id,
                        target_character_id, responds_to, total, result, push_context, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (responds_to, actor_id) WHERE responds_to IS NOT NULL AND parent_id IS NULL DO NOTHING`,
    [
      roll.rollId,
      roll.characterId,
      roll.campaignId,
      by.actorId,
      roll.result.audience,
      roll.privateTo,
      roll.parentId,
      roll.result.targetCharacterId ?? null,
      roll.result.respondsTo ?? null,
      roll.result.total,
      JSON.stringify(roll.result),
      roll.pushContext && JSON.stringify(roll.pushContext),
      by.at,
    ],
  );
  return rowCount === 1;
}

type Placed = Pick<CharacterRecord, "characterId" | "placement">;

/** Whose decks a character draws from: its campaign's, or at home its own. */
export const deckOwner = ({ characterId, placement }: Placed) =>
  placement === null
    ? ({ column: "character_id", id: characterId } as const)
    : ({ column: "campaign_id", id: placement.campaignId } as const);

/**
 * A deck as it lies. In a campaign it is held until the transaction ends,
 * because others draw from it too.
 */
export async function findDeck(tx: Queryable, character: Placed, deckId: string): Promise<DeckContext> {
  const { column, id } = deckOwner(character);
  if (character.placement !== null) {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`deck:${id}:${deckId}`]);
  }
  const { rows } = await tx.query<{ shuffle_id: string; remaining: string[] }>(
    `SELECT shuffle_id, remaining FROM deck_states WHERE ${column} = $1 AND deck_id = $2`,
    [id, deckId],
  );
  const row = rows[0];
  return { state: row === undefined ? null : { shuffleId: row.shuffle_id, remaining: row.remaining } };
}

export async function writeDeck(tx: Queryable, character: Placed, deck: DeckState): Promise<void> {
  const { column, id } = deckOwner(character);
  await tx.query(
    `INSERT INTO deck_states (${column}, deck_id, shuffle_id, remaining) VALUES ($1, $2, $3, $4)
     ON CONFLICT (campaign_id, character_id, deck_id) DO UPDATE
       SET shuffle_id = EXCLUDED.shuffle_id, remaining = EXCLUDED.remaining`,
    [id, deck.deckId, deck.shuffleId, JSON.stringify(deck.remaining)],
  );
}
