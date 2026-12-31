import type { CharacterActivity, PlayedActivity } from "@sweetroll/contracts";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { IS_PLAYED, PLAYED } from "./played.ts";
import type { FoundCharacter } from "./records.ts";
import { rollJson, rollsSeen, tableRollsSeen } from "./roll-records.ts";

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

/** What a list shows of an event `a` and its roll `r`. */
const SHOWN = `a.id, a.kind, a.character_revision, a.payload, a.request_id, a.occurred_at,
  to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position,
  a.roll_id, r.result`;

const eventJson = (row: ActivityRow): CharacterActivity["events"][number] => ({
  eventId: row.id,
  kind: row.kind,
  characterRevision: row.character_revision,
  rollId: row.roll_id,
  ...(row.roll_id !== null &&
    row.result !== null && { roll: rollJson({ rollId: row.roll_id, result: row.result }) }),
  payload: row.payload,
  requestId: row.request_id,
  occurredAt: row.occurred_at.toISOString(),
});

const placeOf = (row: ActivityRow): string[] => [row.position, row.id];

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
    `SELECT ${SHOWN}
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
  return pageOf(rows, limit, eventJson, placeOf);
}

/** The same for every character that a person plays, as one list. */
export async function listPlayedActivity(tx: Queryable, userId: string, { limit, after }: After) {
  const gm = tableRollsSeen("owner", userId, 5);
  const player = tableRollsSeen("player", userId, 5 + gm.params.length);
  const { rows } = await tx.query<ActivityRow & { of_character: string; of_name: string }>(
    `SELECT latest.*, ch.id AS of_character, ch.name AS of_name
     FROM ${PLAYED}
       CROSS JOIN LATERAL (
         SELECT ${SHOWN}
         FROM activity a LEFT JOIN rolls r ON r.id = a.roll_id
         WHERE a.character_id = ch.id AND a.campaign_id IS NOT DISTINCT FROM ch.campaign_id
           AND (a.roll_id IS NULL OR ch.campaign_id IS NULL
                OR CASE WHEN m.role = 'player' THEN ${player.sql} ELSE ${gm.sql} END)
           AND ($2::timestamptz IS NULL OR (a.occurred_at, a.id) < ($2, $3::uuid))
         ORDER BY a.occurred_at DESC, a.id DESC LIMIT $4) latest
     WHERE ${IS_PLAYED}
     ORDER BY latest.occurred_at DESC, latest.id DESC LIMIT $4`,
    [userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1, ...gm.params, ...player.params],
  );
  return pageOf(
    rows,
    limit,
    (row): PlayedActivity["events"][number] => ({
      ...eventJson(row),
      character: { characterId: row.of_character, name: row.of_name },
    }),
    placeOf,
  );
}
