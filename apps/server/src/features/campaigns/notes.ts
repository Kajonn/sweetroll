import { randomUUID } from "node:crypto";
import type { Content, ContentAudience, ContentPreview, ContentStatus } from "@sweetroll/contracts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  type Rejection,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import type { After } from "../../platform/pages.ts";
import { campaignRights, isGm, previewReach, reachOf } from "../../policy/campaigns.ts";
import type { CharacterServices } from "../characters/services.ts";
import { notFound } from "../systems/services.ts";
import { noteChanged } from "./changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import {
  findNote,
  listNotes,
  type NoteRecord,
  noteJson,
  openNote,
  saveNote,
  saveReaders,
} from "./note-records.ts";
import { activeMembers, type OpenCampaign, openCampaign } from "./records.ts";

// Notes: what GMs write for the table or for themselves, and what a player
// writes for themselves. A hidden note is kept and can be recovered.

const notReaders = reject("bad_request", "Only members of the campaign can be named as readers.");

/** What a change of a note leaves behind. Who may not read the note does not see its activity either. */
const noteTrace = (note: NoteRecord, kind: string, before?: NoteRecord) => {
  const { campaignId, noteId } = note;
  return {
    ...campaignTrace(campaignId, kind, { noteId }),
    activity: [{ kind, campaignId, noteId }],
    announce: [noteChanged(note, before)],
  };
};

export type WriteNote = OnCampaign & {
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly audience?: ContentAudience | undefined;
  readonly grantedUserIds?: readonly string[] | undefined;
};
type NewNote = { readonly request: WriteNote; readonly noteId: string };
type Writing = OpenCampaign & { readonly members: ReadonlySet<string> };

/** User IDs as the database writes them, each in its place. */
const sorted = (ids: readonly string[]): string[] => ids.map((id) => id.toLowerCase()).sort();

const isNamedOutside = (members: ReadonlySet<string>, readers: readonly string[]): boolean =>
  readers.some((id) => !members.has(id));

const writeFeature: Feature<NewNote, Writing, NoteRecord, Content> = {
  ...inCampaign,
  kind: "note.write",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    const open = await openCampaign(tx, principal, request.campaignId, "shared");
    if (open === undefined) return undefined;
    const members = await activeMembers(tx, open.campaign.campaignId, request.grantedUserIds ?? []);
    return { ...open, members: new Set(members.keys()) };
  },
  decide(open, { request, noteId }, { principal, now }) {
    const refused = refuseClosed(open);
    if (refused !== undefined) return refused;
    const { campaign, seat, members } = open;
    const gm = isGm(seat.role);
    const { title = "", body = "", tags = [], audience = gm ? "gm_only" : "owner_only" } = request;
    const readers = sorted(request.grantedUserIds ?? []);
    if (!gm && (audience !== "owner_only" || readers.length > 0)) {
      return reject("bad_request", "A player's note is their own. Only GMs share notes.");
    }
    if (isNamedOutside(members, readers)) return notReaders;
    const time = now.toISOString();
    const note: NoteRecord = {
      noteId,
      campaignId: campaign.campaignId,
      creatorId: principal.userId,
      audience,
      title,
      body,
      tags,
      readers,
      revision: 1,
      accessRevision: 1,
      deletedAt: null,
      createdAt: time,
      updatedAt: time,
    };
    const result = noteJson(note, { userId: principal.userId, role: seat.role });
    return { ok: true, change: note, result, ...noteTrace(note, "content_created") };
  },
  async save(tx, _open, note) {
    await saveNote(tx, note);
    await saveReaders(tx, note);
  },
};
export const writeNote = (
  { kernel }: CharacterServices,
  principal: Principal,
  request: WriteNote,
  meta: CommandMeta,
): Promise<CommandResult<Content>> =>
  runCommand(kernel, writeFeature, principal, { request, noteId: randomUUID() }, meta);

type OnNote = { readonly contentId: string };
type WithNote = OpenCampaign & { readonly note: NoteRecord };

/** Its writer and the GMs change a note, as long as they read it. */
const manages = ({ note, seat }: WithNote, { userId }: Principal): boolean =>
  note.creatorId === userId || isGm(seat.role);

const refuseUnmanaged = (open: WithNote, principal: Principal): Rejection | undefined =>
  manages(open, principal) ? undefined : reject("forbidden", "Only its writer and the GMs change a note.");

/** The next revision of a note. `access` when someone may read it who did not before, or no longer. */
function changedNote(
  note: NoteRecord,
  now: Date,
  touches: "access" | "content",
  change: Partial<NoteRecord>,
): NoteRecord {
  return {
    ...note,
    ...change,
    revision: note.revision + 1,
    accessRevision: note.accessRevision + (touches === "access" ? 1 : 0),
    updatedAt: now.toISOString(),
  };
}

const savedNote = (open: WithNote, principal: Principal, note: NoteRecord, kind: string) => ({
  ok: true as const,
  change: note,
  result: noteJson(note, { userId: principal.userId, role: open.seat.role }),
  ...noteTrace(note, kind, open.note),
});

export type EditNote = OnNote & {
  readonly title?: string | undefined;
  readonly body?: string | undefined;
  readonly tags?: readonly string[] | undefined;
  readonly audience?: ContentAudience | undefined;
};

const onNote = {
  ...inCampaign,
  async load(tx, { contentId }, principal) {
    const open = await openNote(tx, principal, contentId, { lock: true });
    return open?.note.deletedAt === null ? open : undefined;
  },
  revision: ({ note }) => note.revision,
  save: (tx, _open, note) => saveNote(tx, note),
} satisfies Partial<Feature<OnNote, WithNote, NoteRecord, Content>>;

export const editNote: Feature<EditNote, WithNote, NoteRecord, Content> = {
  ...onNote,
  kind: "note.edit",
  decide(open, { title, body, tags, audience }, { principal, now }) {
    const { note, seat } = open;
    const refused = refuseUnmanaged(open, principal) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (title === undefined && body === undefined && tags === undefined && audience === undefined) {
      return reject("bad_request", "Send a title, a text, tags or an audience to change.");
    }
    const shares = audience !== undefined && audience !== note.audience;
    if (shares && !isGm(seat.role)) return reject("forbidden", "Only a GM decides who reads a note.");
    const next = changedNote(note, now, shares ? "access" : "content", {
      title: title ?? note.title,
      body: body ?? note.body,
      tags: tags ?? note.tags,
      audience: audience ?? note.audience,
    });
    return savedNote(open, principal, next, "content_updated");
  },
};

type NameReaders = OnNote & { readonly grantedUserIds: readonly string[] };

export const nameReaders: Feature<
  NameReaders,
  WithNote & { readonly members: ReadonlySet<string> },
  NoteRecord,
  Content
> = {
  ...inCampaign,
  kind: "note.readers",
  revision: onNote.revision,
  async load(tx, command, principal) {
    const open = await onNote.load(tx, command, principal);
    if (open === undefined) return undefined;
    const members = await activeMembers(tx, open.campaign.campaignId, command.grantedUserIds);
    return { ...open, members: new Set(members.keys()) };
  },
  decide(open, { grantedUserIds }, { principal, now }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    const readers = sorted(grantedUserIds);
    if (isNamedOutside(open.members, readers)) return notReaders;
    const next = changedNote(open.note, now, "access", { readers });
    return savedNote(open, principal, next, "content_grants_replaced");
  },
  async save(tx, _open, note) {
    await saveNote(tx, note);
    await saveReaders(tx, note);
  },
};

const { replay: _whileRead, ...hides } = onNote;

/** Hides a note from everyone. Who did gets the answer again, although they no longer read the note. */
export const hideNote: Feature<OnNote, WithNote, NoteRecord, Content> = {
  ...hides,
  kind: "note.hide",
  decide(open, _command, { principal, now }) {
    const refused = refuseUnmanaged(open, principal) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    const next = changedNote(open.note, now, "access", { deletedAt: now.toISOString() });
    return savedNote(open, principal, next, "content_deleted");
  },
};

/** For whoever may recover it a hidden note exists, for nobody else. */
export const recoverNote: Feature<OnNote, WithNote, NoteRecord, Content> = {
  ...onNote,
  kind: "note.recover",
  async load(tx, { contentId }, principal) {
    const open = await openNote(tx, principal, contentId, { lock: true });
    return open && manages(open, principal) ? open : undefined;
  },
  decide(open, _command, { principal, now }) {
    const refused = refuseClosed(open);
    if (refused !== undefined) return refused;
    if (open.note.deletedAt === null) return reject("conflict", "The note is not hidden.");
    const next = changedNote(open.note, now, "access", { deletedAt: null });
    return savedNote(open, principal, next, "content_recovered");
  },
};

export async function readNote(
  tx: Queryable,
  principal: Principal,
  noteId: string,
): Promise<CommandResult<Content>> {
  const open = await openNote(tx, principal, noteId);
  if (open?.note.deletedAt !== null || !campaignRights(principal, open.seat.role).read) return notFound;
  const reader = { userId: principal.userId, role: open.seat.role };
  return { ok: true, replayed: false, result: noteJson(open.note, reader) };
}

/** The notes that a member reads; of the hidden ones those that they may recover. */
export const listOwnView = (
  tx: Queryable,
  { campaign, seat }: OpenCampaign,
  { userId }: Principal,
  status: ContentStatus,
  page: After,
) =>
  listNotes(
    tx,
    {
      campaignId: campaign.campaignId,
      reach: reachOf("note", seat.role),
      userId,
      status,
      writtenBy: status === "deleted" && !isGm(seat.role) ? userId : undefined,
    },
    page,
  );

export type PreviewNotes = OnCampaign & {
  readonly targetUserId: string;
  readonly contentId?: string | undefined;
};

/** What another member reads, without what is theirs alone. */
export async function previewNotes(
  tx: Queryable,
  principal: Principal,
  { campaignId, targetUserId, contentId }: PreviewNotes,
): Promise<CommandResult<ContentPreview>> {
  const entered = await enterCampaign(tx, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const { campaign } = entered.result;
  const userId = targetUserId.toLowerCase();
  const seat = (await activeMembers(tx, campaign.campaignId, [userId])).get(userId);
  if (seat === undefined) return failure("not_found", "This person is not a member of the campaign.");
  const reach = previewReach("note", seat.role);
  if (contentId === undefined) {
    const query = { campaignId: campaign.campaignId, reach, userId, status: "active" } as const;
    const { items } = await listNotes(tx, query, { limit: null });
    return { ok: true, replayed: false, result: { content: items } };
  }
  const note = await findNote(tx, contentId, { reach, userId });
  if (note?.deletedAt !== null || note.campaignId !== campaign.campaignId) return notFound;
  return { ok: true, replayed: false, result: { content: noteJson(note, { userId, role: seat.role }) } };
}
