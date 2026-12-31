import { SystemPresentationSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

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
import { Lifecycle } from "./systems.ts";

// Campaigns, the people in them, and invitations.

export const MemberRole = literals("owner", "co_gm", "player");
export type MemberRole = Static<typeof MemberRole>;
/** The owner is whoever opened the campaign, so nobody is invited as one. */
export const InvitedRole = literals("player", "co_gm");
export type InvitedRole = Static<typeof InvitedRole>;

const Title = Type.String({ minLength: 1, maxLength: 200, pattern: "\\S" });
const Description = Type.String({ maxLength: 10_000 });

/** What a change of a campaign sends. */
export const campaignCommand = { expectedCampaignRevision: Revision, idempotencyKey: IdempotencyKey };
export const campaignParams = object({ campaignId: Uuid });
const memberParams = object({ campaignId: Uuid, userId: Uuid });
const invitationParams = object({ campaignId: Uuid, invitationId: Uuid });

export const Campaign = object({
  campaignId: Uuid,
  ownerId: Uuid,
  systemVersionId: Uuid,
  title: Text,
  description: Text,
  status: Lifecycle,
  revision: Revision,
  accessRevision: { ...Revision, description: "Rises with every change of who may do what." },
  archivedAt: nullable(DateTime),
  createdAt: DateTime,
  updatedAt: DateTime,
  presentation: Type.Optional(SystemPresentationSchema),
});
export type Campaign = Static<typeof Campaign>;

export const CampaignPage = object({
  campaigns: Type.Array(
    object({
      campaignId: Uuid,
      title: Text,
      status: Lifecycle,
      revision: Revision,
      accessRevision: Revision,
      updatedAt: DateTime,
      role: { ...MemberRole, description: "What you are in it." },
      ownerName: nullable(Text),
      systemName: Text,
      characters: Type.Array(Text, { description: "The names of the characters that you play in it." }),
    }),
  ),
  nextCursor: nullable(Cursor),
});
export type CampaignPage = Static<typeof CampaignPage>;

const Generation = Type.Integer({
  minimum: 0,
  description: "Rises when the person leaves, so that a later membership is not the same one.",
});

export const Member = object({
  campaignId: Uuid,
  userId: Uuid,
  role: MemberRole,
  status: literals("active", "removed"),
  generation: Generation,
  displayName: Type.Optional(nullable(Text)),
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type Member = Static<typeof Member>;
export const MemberPage = object({ members: Type.Array(Member), nextCursor: nullable(Cursor) });
export type MemberPage = Static<typeof MemberPage>;

export const InvitationStatus = literals("pending", "accepted", "declined", "revoked");
export type InvitationStatus = Static<typeof InvitationStatus>;

export const IssuedInvitation = object({
  invitationId: Uuid,
  campaignId: Uuid,
  intendedRole: InvitedRole,
  status: InvitationStatus,
  expiresAt: DateTime,
  invitationRevision: Revision,
  issuedBy: Uuid,
  token: Type.Optional({ ...Text, description: "Told once, in the answer that made it." }),
  tokenUnavailable: Type.Optional(
    Type.Literal(true, {
      description:
        "A repeat of the request cannot tell the token again. Rotate the invitation to get a new one.",
    }),
  ),
});
export type IssuedInvitation = Static<typeof IssuedInvitation>;

export const InvitationPage = object({
  invitations: Type.Array(
    object({
      invitationId: Uuid,
      intendedRole: InvitedRole,
      status: InvitationStatus,
      expiresAt: DateTime,
      invitationRevision: Revision,
      issuedBy: Uuid,
      createdAt: DateTime,
    }),
  ),
  nextCursor: nullable(Cursor),
});
export type InvitationPage = Static<typeof InvitationPage>;

export const InvitationReview = object({
  invitationId: Uuid,
  campaignId: Uuid,
  campaignTitle: Text,
  systemVersionId: Uuid,
  systemName: Text,
  inviterDisplayName: Text,
  intendedRole: InvitedRole,
  expiresAt: DateTime,
  invitationRevision: Revision,
  accessRevision: Revision,
});
export type InvitationReview = Static<typeof InvitationReview>;

export const InvitationAcceptance = object({
  invitationId: Uuid,
  campaignId: Uuid,
  membership: Member,
  membershipGeneration: Generation,
});
export type InvitationAcceptance = Static<typeof InvitationAcceptance>;

export const InvitationDeclination = object({
  invitationId: Uuid,
  campaignId: Uuid,
  status: Type.Literal("declined"),
});
export type InvitationDeclination = Static<typeof InvitationDeclination>;

const InvitationToken = Type.String({
  minLength: 1,
  maxLength: 512,
  description: "The token of an invitation. Send it only in a request body; it is never logged.",
});
const answerInvitation = object({
  campaignId: Uuid,
  token: InvitationToken,
  expectedInvitationRevision: Revision,
  reviewedAccessRevision: Revision,
  idempotencyKey: IdempotencyKey,
});

const read = { access: "campaigns:read" } as const;
const write = { access: "campaigns:write" } as const;

export const campaignRoutes = {
  listCampaigns: route({
    id: "listCampaigns",
    method: "GET",
    path: "/campaigns",
    description: "List the campaigns you are in, the newest first.",
    ...read,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CampaignPage },
  }),
  createCampaign: route({
    id: "createCampaign",
    method: "POST",
    path: "/campaigns",
    description: "Open a campaign on a published system version you may use. You become its owner.",
    ...write,
    body: object({
      systemVersionId: Uuid,
      title: Title,
      description: Type.Optional(Description),
      idempotencyKey: IdempotencyKey,
    }),
    example: {
      systemVersionId: "00000000-0000-4000-8000-000000000001",
      title: "River Keep",
      idempotencyKey: "campaign-create-1",
    },
    success: { status: 201, schema: Campaign },
  }),
  readCampaign: route({
    id: "readCampaign",
    method: "GET",
    path: "/campaigns/{campaignId}",
    description: "Read a campaign you are in.",
    ...read,
    params: campaignParams,
    success: { status: 200, schema: Campaign },
  }),
  updateCampaign: route({
    id: "updateCampaign",
    method: "PATCH",
    path: "/campaigns/{campaignId}",
    description: "Change the title or the description. For GMs.",
    ...write,
    params: campaignParams,
    body: object({
      title: Type.Optional(Title),
      description: Type.Optional(Description),
      ...campaignCommand,
    }),
    example: { title: "River Keep", expectedCampaignRevision: 2, idempotencyKey: "campaign-edit-1" },
    success: { status: 200, schema: Campaign },
  }),
  archiveCampaign: route({
    id: "archiveCampaign",
    method: "POST",
    path: "/campaigns/{campaignId}/archive",
    description: "Archive a campaign. It can be read and left, but nothing in it can be played or changed.",
    ...write,
    params: campaignParams,
    body: object(campaignCommand),
    success: { status: 200, schema: Campaign },
  }),
  recoverCampaign: route({
    id: "recoverCampaign",
    method: "POST",
    path: "/campaigns/{campaignId}/recover",
    description: "Recover an archived campaign.",
    ...write,
    params: campaignParams,
    body: object(campaignCommand),
    success: { status: 200, schema: Campaign },
  }),
  listCampaignMembers: route({
    id: "listCampaignMembers",
    method: "GET",
    path: "/campaigns/{campaignId}/members",
    description: "List who is and was in the campaign, with the names of those who still are.",
    ...read,
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: MemberPage },
  }),
  changeMemberRole: route({
    id: "changeMemberRole",
    method: "PATCH",
    path: "/campaigns/{campaignId}/members/{userId}",
    description: "Make a player a co-GM, or a co-GM a player. For the owner.",
    ...write,
    params: memberParams,
    body: object({ role: InvitedRole, ...campaignCommand }),
    success: { status: 200, schema: Member },
  }),
  removeMember: route({
    id: "removeMember",
    method: "DELETE",
    path: "/campaigns/{campaignId}/members/{userId}",
    description:
      "Remove a member, or leave with your own user ID. Characters that the person brought go home with them.",
    ...write,
    params: memberParams,
    body: object(campaignCommand),
    success: { status: 200, schema: Member },
  }),
  listInvitations: route({
    id: "listInvitations",
    method: "GET",
    path: "/campaigns/{campaignId}/invitations",
    description: "List invitations without their tokens, the newest first. For GMs.",
    ...read,
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: InvitationPage },
  }),
  issueInvitation: route({
    id: "issueInvitation",
    method: "POST",
    path: "/campaigns/{campaignId}/invitations",
    description:
      "Make an invitation for one person. Its token is in this answer only. It lasts 7 days, or until expiresAt within 30 days. For GMs; only the owner invites co-GMs.",
    ...write,
    params: campaignParams,
    body: object({ intendedRole: InvitedRole, expiresAt: Type.Optional(DateTime), ...campaignCommand }),
    example: { intendedRole: "player", expectedCampaignRevision: 1, idempotencyKey: "invite-1" },
    success: { status: 201, schema: IssuedInvitation },
  }),
  rotateInvitation: route({
    id: "rotateInvitation",
    method: "POST",
    path: "/campaigns/{campaignId}/invitations/{invitationId}/rotate",
    description: "Give a pending invitation a new token. The old one stops working.",
    ...write,
    params: invitationParams,
    body: object({
      expectedInvitationRevision: Revision,
      expiresAt: Type.Optional(DateTime),
      ...campaignCommand,
    }),
    success: { status: 200, schema: IssuedInvitation },
  }),
  revokeInvitation: route({
    id: "revokeInvitation",
    method: "POST",
    path: "/campaigns/{campaignId}/invitations/{invitationId}/revoke",
    description: "Take back a pending invitation.",
    ...write,
    params: invitationParams,
    body: object({ expectedInvitationRevision: Revision, ...campaignCommand }),
    success: { status: 200, schema: IssuedInvitation },
  }),
  reviewInvitation: route({
    id: "reviewInvitation",
    method: "POST",
    path: "/invitations/review",
    description: "Read which campaign and role an invitation offers, before accepting or declining it.",
    ...read,
    body: object({ token: InvitationToken }),
    success: { status: 200, schema: InvitationReview },
  }),
  acceptInvitation: route({
    id: "acceptInvitation",
    method: "POST",
    path: "/invitations/accept",
    description: "Join the campaign, with the token and the revisions that the review showed.",
    ...write,
    body: answerInvitation,
    success: { status: 200, schema: InvitationAcceptance },
  }),
  declineInvitation: route({
    id: "declineInvitation",
    method: "POST",
    path: "/invitations/decline",
    description: "Decline the invitation, with the token and the revisions that the review showed.",
    ...write,
    body: answerInvitation,
    success: { status: 200, schema: InvitationDeclination },
  }),
} as const;
