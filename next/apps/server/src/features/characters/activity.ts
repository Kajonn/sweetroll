import type { CharacterActivity } from "@sweetroll/contracts";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import type { FoundCharacter } from "./records.ts";
import { rollJson, rollsSeen } from "./roll-records.ts";

type ActivityRow = {
  id: string;
  kind: string;
  character_revision: number;
  payload: Record<string, unknown>;
  request_id: string;
  occurred_at: Date;
  /** The time with every digit it is sorted by. */
  position: string;
  roll_id: string | null;
  result: RollResultV1 | null;
};

/**
 * What happened to a character where it is now, newest first, with the rolls
 * that the person sees. What was done at home is not shown in a campaign, nor
 * the other way round.
 */
export async function listActivity(
  tx: Queryable,
  character: FoundCharacter,
  userId: string,
  { limit, after }: After,
) {
  const { sql, params } = rollsSeen(character, userId);
  const next = (offset: number) => `$${params.length + offset}`;
  const { rows } = await tx.query<ActivityRow>(
    `SELECT a.id, a.kind, a.character_revision, a.payload, a.request_id, a.occurred_at,
            to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position,
            a.roll_id, r.result
     FROM activity a LEFT JOIN rolls r ON r.id = a.roll_id
     WHERE a.character_id = ${next(1)} AND a.campaign_id IS NOT DISTINCT FROM ${next(2)}
       AND (a.roll_id IS NULL OR (${sql}))
       AND (${next(3)}::timestamptz IS NULL OR (a.occurred_at, a.id) < (${next(3)}, ${next(4)}::uuid))
     ORDER BY a.occurred_at DESC, a.id DESC LIMIT ${next(5)}`,
    [
      ...params,
      character.characterId,
      character.placement?.campaignId ?? null,
      after?.[0] ?? null,
      after?.[1] ?? null,
      limit + 1,
    ],
  );
  return pageOf(
    rows,
    limit,
    (row): CharacterActivity["events"][number] => ({
      eventId: row.id,
      kind: row.kind,
      characterRevision: row.character_revision,
      rollId: row.roll_id,
      ...(row.roll_id !== null &&
        row.result !== null && { roll: rollJson({ rollId: row.roll_id, result: row.result }) }),
      payload: row.payload,
      requestId: row.request_id,
      occurredAt: row.occurred_at.toISOString(),
    }),
    (row) => [row.position, row.id],
  );
}
