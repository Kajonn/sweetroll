import type { Roll } from "@sweetroll/contracts";
import type { DeckContext, DeckState, PushContext } from "@sweetroll/rules";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import type { Queryable } from "../../platform/database.ts";

// Saved rolls and decks. A roll never changes once it is written.

export type RollRecord = {
  readonly rollId: string;
  readonly characterId: string;
  readonly result: RollResultV1;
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

export async function findRoll(
  tx: Queryable,
  characterId: string,
  rollId: string,
): Promise<StoredRoll | undefined> {
  const { rows } = await tx.query<{
    result: RollResultV1;
    push_context: PushContext | null;
    parent_id: string | null;
    pushed: boolean;
  }>(
    `SELECT result, push_context, parent_id,
            EXISTS (SELECT 1 FROM rolls child WHERE child.parent_id = rolls.id) AS pushed
     FROM rolls WHERE id = $1 AND character_id = $2`,
    [rollId, characterId],
  );
  const row = rows[0];
  return (
    row && {
      rollId: rollId.toLowerCase(),
      characterId,
      result: row.result,
      pushContext: row.push_context,
      parentId: row.parent_id,
      pushed: row.pushed,
    }
  );
}

export async function insertRoll(
  tx: Queryable,
  roll: RollRecord,
  by: { readonly actorId: string; readonly at: Date },
): Promise<void> {
  await tx.query(
    `INSERT INTO rolls (id, character_id, actor_id, audience, parent_id, total, result, push_context, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      roll.rollId,
      roll.characterId,
      by.actorId,
      roll.result.audience,
      roll.parentId,
      roll.result.total,
      JSON.stringify(roll.result),
      roll.pushContext && JSON.stringify(roll.pushContext),
      by.at,
    ],
  );
}

export async function findDeck(tx: Queryable, characterId: string, deckId: string): Promise<DeckContext> {
  const { rows } = await tx.query<{ shuffle_id: string; remaining: string[] }>(
    "SELECT shuffle_id, remaining FROM deck_states WHERE character_id = $1 AND deck_id = $2",
    [characterId, deckId],
  );
  const row = rows[0];
  return { state: row === undefined ? null : { shuffleId: row.shuffle_id, remaining: row.remaining } };
}

export async function writeDeck(tx: Queryable, characterId: string, deck: DeckState): Promise<void> {
  await tx.query(
    `INSERT INTO deck_states (character_id, deck_id, shuffle_id, remaining) VALUES ($1, $2, $3, $4)
     ON CONFLICT (character_id, deck_id) DO UPDATE
       SET shuffle_id = EXCLUDED.shuffle_id, remaining = EXCLUDED.remaining`,
    [characterId, deck.deckId, deck.shuffleId, JSON.stringify(deck.remaining)],
  );
}
