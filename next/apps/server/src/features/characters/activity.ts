import type { CharacterActivity } from "@sweetroll/contracts";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "./records.ts";
import { rollJson } from "./roll-records.ts";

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

/** What happened to a character, newest first, with the rolls that were made. */
export async function listActivity(tx: Queryable, characterId: string, { limit, after }: After) {
  const { rows } = await tx.query<ActivityRow>(
    `SELECT a.id, a.kind, a.character_revision, a.payload, a.request_id, a.occurred_at,
            to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position,
            a.roll_id, r.result
     FROM activity a LEFT JOIN rolls r ON r.id = a.roll_id
     WHERE a.character_id = $1
       AND ($2::timestamptz IS NULL OR (a.occurred_at, a.id) < ($2, $3::uuid))
     ORDER BY a.occurred_at DESC, a.id DESC LIMIT $4`,
    [characterId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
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
