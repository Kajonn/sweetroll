import { type Static, Type } from "@sinclair/typebox";

import { UserIds } from "./campaign-characters.ts";
import { campaignParams } from "./campaigns.ts";
import {
  Cursor,
  DateTime,
  IdempotencyKey,
  literals,
  nullable,
  object,
  pageQuery,
  Revision,
  Text,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";

// Notes of a campaign and who reads them.

export const ContentAudience = literals("gm_only", "all_players", "selected_players", "owner_only");
export type ContentAudience = Static<typeof ContentAudience>;
export const ContentStatus = literals("active", "deleted");
export type ContentStatus = Static<typeof ContentStatus>;

const summary = {
  contentId: Uuid,
  campaignId: Uuid,
  creatorId: Uuid,
  audience: ContentAudience,
  title: Text,
  tags: Type.Array(Text),
  revision: Revision,
  accessRevision: Revision,
  status: ContentStatus,
  createdAt: DateTime,
  updatedAt: DateTime,
};
export const ContentSummary = object(summary);
export type ContentSummary = Static<typeof ContentSummary>;
export const Content = object({
  ...summary,
  body: Text,
  deletedAt: nullable(DateTime),
  grantedUserIds: Type.Optional(
    Type.Array(Uuid, { description: "The selected readers. Only GMs and the writer see them." }),
  ),
});
export type Content = Static<typeof Content>;
export const ContentPage = object({ content: Type.Array(ContentSummary), nextCursor: nullable(Cursor) });
export type ContentPage = Static<typeof ContentPage>;
export const ContentPreview = object({
  content: Type.Union([Type.Array(ContentSummary), Content], {
    description: "The notes that the member reads, or one note when contentId was sent.",
  }),
});
export type ContentPreview = Static<typeof ContentPreview>;

const text = {
  title: Type.Optional(Type.String({ maxLength: 200 })),
  body: Type.Optional(Type.String({ maxLength: 100_000 })),
  tags: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 50 }), { maxItems: 20 })),
};
const contentCommand = { expectedContentRevision: Revision, idempotencyKey: IdempotencyKey };
const contentParams = object({ contentId: Uuid });
/** A note's text can take several bytes a character. */
const CONTENT_BODY_LIMIT = 512 * 1024;

const read = { access: "campaigns:read" } as const;
const write = { access: "campaigns:write" } as const;

export const campaignContentRoutes = {
  listCampaignContent: route({
    id: "listCampaignContent",
    method: "GET",
    path: "/campaigns/{campaignId}/content",
    description:
      "List the notes you may read, the newest first. With status=deleted, the hidden ones that you may recover.",
    ...read,
    params: campaignParams,
    query: object({ ...pageQuery(Cursor).properties, status: Type.Optional(ContentStatus) }),
    success: { status: 200, schema: ContentPage },
  }),
  createCampaignContent: route({
    id: "createCampaignContent",
    method: "POST",
    path: "/campaigns/{campaignId}/content",
    description:
      "Write a note. A GM chooses who reads it, and starts with GMs only. A player's note is their own.",
    ...write,
    params: campaignParams,
    body: object({
      ...text,
      audience: Type.Optional(ContentAudience),
      grantedUserIds: Type.Optional(UserIds),
      idempotencyKey: IdempotencyKey,
    }),
    example: { title: "The bridge", body: "It is out.", audience: "all_players", idempotencyKey: "note-1" },
    success: { status: 201, schema: Content },
    bodyLimit: CONTENT_BODY_LIMIT,
  }),
  previewCampaignContent: route({
    id: "previewCampaignContent",
    method: "POST",
    path: "/campaigns/{campaignId}/content-preview",
    description:
      "Read the notes, or one note, as another member sees them. Their private notes are left out. For GMs.",
    ...read,
    params: campaignParams,
    body: object({ targetUserId: Uuid, contentId: Type.Optional(Uuid) }),
    success: { status: 200, schema: ContentPreview },
  }),
  readCampaignContent: route({
    id: "readCampaignContent",
    method: "GET",
    path: "/content/{contentId}",
    description: "Read a note you may read.",
    ...read,
    params: contentParams,
    success: { status: 200, schema: Content },
  }),
  updateCampaignContent: route({
    id: "updateCampaignContent",
    method: "PATCH",
    path: "/content/{contentId}",
    description: "Change a note or who reads it.",
    ...write,
    params: contentParams,
    body: object({ ...text, audience: Type.Optional(ContentAudience), ...contentCommand }),
    success: { status: 200, schema: Content },
    bodyLimit: CONTENT_BODY_LIMIT,
  }),
  hideCampaignContent: route({
    id: "hideCampaignContent",
    method: "DELETE",
    path: "/content/{contentId}",
    description: "Hide a note from everyone. It can be recovered.",
    ...write,
    params: contentParams,
    body: object(contentCommand),
    success: { status: 200, schema: Content },
  }),
  replaceContentGrants: route({
    id: "replaceContentGrants",
    method: "POST",
    path: "/content/{contentId}/grants",
    description: "Set the selected readers of a note. For GMs.",
    ...write,
    params: contentParams,
    body: object({ grantedUserIds: UserIds, ...contentCommand }),
    success: { status: 200, schema: Content },
  }),
  recoverCampaignContent: route({
    id: "recoverCampaignContent",
    method: "POST",
    path: "/content/{contentId}/recover",
    description: "Recover a hidden note at the revision that the list shows.",
    ...write,
    params: contentParams,
    body: object(contentCommand),
    success: { status: 200, schema: Content },
  }),
} as const;
