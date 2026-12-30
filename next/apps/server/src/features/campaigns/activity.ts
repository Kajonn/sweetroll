import type { CampaignActivity } from "@sweetroll/contracts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { reachOf } from "../../policy/campaigns.ts";
import { tableRollsSeen } from "../characters/roll-records.ts";
import { notesSeen } from "./note-records.ts";
import type { OpenCampaign } from "./records.ts";

type EventRow = {
  id: string;
  kind: string;
  actor_id: string;
  note_id: string | null;
  roll_id: string | null;
  request_id: string;
  occurred_at: Date;
  /** The time with every digit it is sorted by. */
  position: string;
};

/**
 * What happened in a campaign, the latest first. What is about a note or a
 * roll shows only while the person may see that: a narrower audience, a
 * hidden note or leaving takes it off the list. What happened on a sheet is
 * in the sheet's own history, except its rolls.
 */
export async function listCampaignActivity(
  tx: Queryable,
  { campaign, seat }: OpenCampaign,
  userId: string,
  { limit, after }: After,
) {
  const rolls = tableRollsSeen(seat.role, userId, 5);
  const notes = notesSeen(reachOf("note", seat.role), userId, 5 + rolls.params.length);
  const { rows } = await tx.query<EventRow>(
    `SELECT a.id, a.kind, a.actor_id, a.note_id, a.roll_id, a.request_id, a.occurred_at,
            to_char(a.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS position
     FROM activity a LEFT JOIN rolls r ON r.id = a.roll_id LEFT JOIN campaign_notes n ON n.id = a.note_id
     WHERE a.campaign_id = $1 AND (a.character_id IS NULL OR a.roll_id IS NOT NULL)
       AND (a.roll_id IS NULL OR ${rolls.sql})
       AND (a.note_id IS NULL OR (n.deleted_at IS NULL AND ${notes.sql}))
       AND ($2::timestamptz IS NULL OR (a.occurred_at, a.id) < ($2, $3::uuid))
     ORDER BY a.occurred_at DESC, a.id DESC LIMIT $4`,
    [
      campaign.campaignId,
      after?.[0] ?? null,
      after?.[1] ?? null,
      limit + 1,
      ...rolls.params,
      ...notes.params,
    ],
  );
  return pageOf(
    rows,
    limit,
    (row): CampaignActivity["events"][number] => ({
      eventId: row.id,
      kind: row.roll_id === null ? row.kind : "roll_executed",
      actorId: row.actor_id,
      sourceContentId: row.note_id,
      sourceRollId: row.roll_id,
      requestId: row.request_id,
      occurredAt: row.occurred_at.toISOString(),
    }),
    (row) => [row.position, row.id],
  );
}
