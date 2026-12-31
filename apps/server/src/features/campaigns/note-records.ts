import type {
  Content,
  ContentAudience,
  ContentStatus,
  ContentSummary,
  MemberRole,
} from "@sweetroll/contracts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { isGm, type Reach, reachOf } from "../../policy/campaigns.ts";
import { type Condition, inReach } from "../../policy/reach-sql.ts";
import { type OpenCampaign, openCampaign } from "./records.ts";

// Rows of notes and who reads them. Who reads a note is decided whenever
// someone asks, from its audience as it is then.

export type NoteRecord = {
  readonly noteId: string;
  readonly campaignId: string;
  readonly creatorId: string;
  readonly audience: ContentAudience;
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  /** The people named. They read the note while its audience is `selected_players`. */
  readonly readers: readonly string[];
  readonly revision: number;
  /** Rises with every change of who reads it. */
  readonly accessRevision: number;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

type SummaryRow = {
  id: string;
  campaign_id: string;
  creator_id: string;
  audience: ContentAudience;
  title: string;
  tags: string[];
  revision: number;
  access_revision: number;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
};
type NoteRow = SummaryRow & { body: string; readers: string[] };

const toSummary = (row: SummaryRow): ContentSummary => ({
  contentId: row.id,
  campaignId: row.campaign_id,
  creatorId: row.creator_id,
  audience: row.audience,
  title: row.title,
  tags: row.tags,
  revision: row.revision,
  accessRevision: row.access_revision,
  status: row.deleted_at === null ? "active" : "deleted",
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

function toNote(row: NoteRow): NoteRecord {
  const { contentId, status: _status, ...summary } = toSummary(row);
  return {
    ...summary,
    noteId: contentId,
    body: row.body,
    readers: row.readers,
    deletedAt: row.deleted_at?.toISOString() ?? null,
  };
}

/** A note as one person gets it. Who else reads it is for the GMs and its writer to know. */
export function noteJson(
  note: NoteRecord,
  reader: { readonly userId: string; readonly role: MemberRole },
): Content {
  const { noteId, readers, deletedAt, tags, ...rest } = note;
  return {
    ...rest,
    contentId: noteId,
    tags: [...tags],
    status: deletedAt === null ? "active" : "deleted",
    deletedAt,
    ...((isGm(reader.role) || note.creatorId === reader.userId) && { grantedUserIds: [...readers] }),
  };
}

const READERS = "(SELECT x.user_id FROM campaign_note_readers x WHERE x.note_id = n.id)";

const SORTED_READERS =
  "ARRAY(SELECT x.user_id FROM campaign_note_readers x WHERE x.note_id = n.id ORDER BY x.user_id) AS readers";

/** Of a campaign's notes `n`, those that a person reads. */
export const notesSeen = (reach: Reach, userId: string, first: number): Condition =>
  inReach(reach, userId, { audience: "n.audience", own: "n.creator_id", named: READERS }, first);

/** One note, hidden or not, when it is among those that `reach` shows to the person. */
export async function findNote(
  tx: Queryable,
  noteId: string,
  { reach, userId }: { readonly reach: Reach; readonly userId: string },
  { lock = false } = {},
): Promise<NoteRecord | undefined> {
  const seen = notesSeen(reach, userId, 2);
  const { rows } = await tx.query<NoteRow>(
    `SELECT n.*, ${SORTED_READERS}
     FROM campaign_notes n WHERE n.id = $1 AND ${seen.sql}${lock ? " FOR UPDATE OF n" : ""}`,
    [noteId, ...seen.params],
  );
  return rows[0] && toNote(rows[0]);
}

/** Every note that shows to the person with its text, by ID. */
export async function readNotes(
  tx: Queryable,
  campaignId: string,
  { reach, userId }: { readonly reach: Reach; readonly userId: string },
): Promise<NoteRecord[]> {
  const seen = notesSeen(reach, userId, 2);
  const { rows } = await tx.query<NoteRow>(
    `SELECT n.*, ${SORTED_READERS} FROM campaign_notes n
     WHERE n.campaign_id = $1 AND n.deleted_at IS NULL AND ${seen.sql} ORDER BY n.id`,
    [campaignId, ...seen.params],
  );
  return rows.map(toNote);
}

/** A note with the campaign it is in, for a member who reads it. */
export async function openNote(
  tx: Queryable,
  principal: Principal,
  noteId: string,
  { lock = false } = {},
): Promise<(OpenCampaign & { readonly note: NoteRecord }) | undefined> {
  const { rows } = await tx.query<{ campaign_id: string }>(
    "SELECT campaign_id FROM campaign_notes WHERE id = $1",
    [noteId],
  );
  const open =
    rows[0] && (await openCampaign(tx, principal, rows[0].campaign_id, lock ? "shared" : undefined));
  if (open === undefined) return undefined;
  const reader = { reach: reachOf("note", open.seat.role), userId: principal.userId };
  const note = await findNote(tx, noteId, reader, { lock });
  return note && { ...open, note };
}

export async function saveNote(tx: Queryable, note: NoteRecord): Promise<void> {
  await tx.query(
    `INSERT INTO campaign_notes (id, campaign_id, creator_id, audience, title, body, tags, revision,
                                 access_revision, deleted_at, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (id) DO UPDATE
       SET audience = EXCLUDED.audience, title = EXCLUDED.title, body = EXCLUDED.body, tags = EXCLUDED.tags,
           revision = EXCLUDED.revision, access_revision = EXCLUDED.access_revision,
           deleted_at = EXCLUDED.deleted_at, updated_at = EXCLUDED.updated_at`,
    [
      note.noteId,
      note.campaignId,
      note.creatorId,
      note.audience,
      note.title,
      note.body,
      note.tags,
      note.revision,
      note.accessRevision,
      note.deletedAt,
      note.createdAt,
      note.updatedAt,
    ],
  );
}

export async function saveReaders(tx: Queryable, { noteId, readers }: NoteRecord): Promise<void> {
  await tx.query("DELETE FROM campaign_note_readers WHERE note_id = $1 AND user_id <> ALL($2)", [
    noteId,
    readers,
  ]);
  await tx.query(
    `INSERT INTO campaign_note_readers (note_id, user_id) SELECT $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [noteId, readers],
  );
}

type ListedNotes = {
  readonly campaignId: string;
  readonly reach: Reach;
  readonly userId: string;
  readonly status: ContentStatus;
  /** Only the notes of this writer. */
  readonly writtenBy?: string | undefined;
};

/** Notes without their text, the newest first. */
export async function listNotes(
  tx: Queryable,
  { campaignId, reach, userId, status, writtenBy }: ListedNotes,
  { limit, after }: Omit<After, "limit"> & { readonly limit: number | null },
) {
  const seen = notesSeen(reach, userId, 6);
  const { rows } = await tx.query<SummaryRow>(
    `SELECT n.id, n.campaign_id, n.creator_id, n.audience, n.title, n.tags, n.revision, n.access_revision,
            n.deleted_at, n.created_at, n.updated_at
     FROM campaign_notes n
     WHERE n.campaign_id = $1 AND n.deleted_at IS ${status === "active" ? "" : "NOT "}NULL
       AND ($2::uuid IS NULL OR n.creator_id = $2)
       AND ($3::timestamptz IS NULL OR (n.created_at, n.id) < ($3, $4::uuid))
       AND ${seen.sql}
     ORDER BY n.created_at DESC, n.id DESC LIMIT $5`,
    [
      campaignId,
      writtenBy ?? null,
      after?.[0] ?? null,
      after?.[1] ?? null,
      limit === null ? null : limit + 1,
      ...seen.params,
    ],
  );
  return pageOf(rows, limit ?? rows.length, toSummary, (row) => [row.created_at.toISOString(), row.id]);
}
