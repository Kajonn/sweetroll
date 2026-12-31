import {
  DefinitionIdSchema,
  DerivedBaseSchema,
  ImageDescriptorSchema,
  ObjectTemplateV1Schema,
  TemplateDefaultsSchema,
  TemplateKindSchema,
} from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { Quantity } from "./characters.ts";
import {
  Cursor,
  DateTime,
  IdempotencyKey,
  IMAGE_BODY_LIMIT,
  ImageRevision,
  imageUpload,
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

// What a GM adds to a campaign's items, spells, abilities and effects, and
// what players suggest for it.

export const TemplateAudience = literals("all_players", "gm_only", "selected_players");
export type TemplateAudience = Static<typeof TemplateAudience>;
export const TemplateGrants = Type.Array(object({ userId: Uuid, generation: Type.Integer({ minimum: 1 }) }), {
  maxItems: 100,
  description: "Selected players, each in the membership they have now.",
});
export type TemplateGrants = Static<typeof TemplateGrants>;

const plainContent = {
  name: Type.String({ minLength: 1, maxLength: 200 }),
  description: Type.Optional(Type.String({ maxLength: 2000 })),
  notes: Type.Optional(Type.String({ maxLength: 2000 })),
  defaultQuantity: Type.Optional({ ...Quantity, description: "Only for items." }),
};
export const ProposalContent = object(plainContent);
export type ProposalContent = Static<typeof ProposalContent>;
export const TemplateContentInput = object({
  ...plainContent,
  defaultValues: Type.Optional(TemplateDefaultsSchema),
});
export type TemplateContentInput = Static<typeof TemplateContentInput>;

export const CampaignTemplate = object({
  templateId: Uuid,
  campaignId: Uuid,
  creatorId: Uuid,
  kind: TemplateKindSchema,
  audience: TemplateAudience,
  grants: { ...TemplateGrants, description: "The selected players; empty for a player who reads it." },
  status: Lifecycle,
  revision: Revision,
  contentRevision: { ...Revision, description: "Rises when the content or the art changes." },
  content: object({ ...TemplateContentInput.properties, base: Type.Optional(DerivedBaseSchema) }),
  image: Type.Optional(ImageDescriptorSchema),
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type CampaignTemplate = Static<typeof CampaignTemplate>;
export const CampaignTemplatePage = object({
  templates: Type.Array(CampaignTemplate),
  nextCursor: nullable(Cursor),
});
export type CampaignTemplatePage = Static<typeof CampaignTemplatePage>;
export const TemplateBases = object({ templates: Type.Array(ObjectTemplateV1Schema) });
export type TemplateBases = Static<typeof TemplateBases>;

export const ProposalStatus = literals("pending", "approved", "rejected");
export type ProposalStatus = Static<typeof ProposalStatus>;
export const Proposal = object({
  proposalId: Uuid,
  campaignId: Uuid,
  submitterId: Uuid,
  kind: TemplateKindSchema,
  content: ProposalContent,
  status: ProposalStatus,
  revision: Revision,
  image: Type.Optional(nullable(ImageDescriptorSchema)),
  imageRevision: Type.Optional(Type.Integer({ minimum: 0 })),
  createdAt: DateTime,
  updatedAt: DateTime,
  decision: nullable(object({ actorId: Uuid, decidedAt: DateTime, reason: nullable(Text) })),
  approvedTemplateId: nullable(Uuid),
  eligibility: Type.Optional(
    object(
      {
        canApprove: Type.Boolean(),
        reason: Type.Union([
          Type.Null(),
          Type.Literal("already_decided"),
          Type.Literal("campaign_archived"),
          Type.Literal("submitter_inactive"),
          Type.Literal("catalog_full"),
        ]),
      },
      "Whether a GM can approve it now. Only GMs see it.",
    ),
  ),
});
export type Proposal = Static<typeof Proposal>;
export const ProposalPage = object({ proposals: Type.Array(Proposal), nextCursor: nullable(Cursor) });
export type ProposalPage = Static<typeof ProposalPage>;
export const ProposalDecision = object({ proposal: Proposal, template: nullable(CampaignTemplate) });
export type ProposalDecision = Static<typeof ProposalDecision>;

export const CampaignImageState = object({
  revision: Type.Integer({ minimum: 0 }),
  image: nullable(ImageDescriptorSchema),
  parentRevision: Type.Optional({
    ...Revision,
    description: "The revision of the suggestion it belongs to.",
  }),
});
export type CampaignImageState = Static<typeof CampaignImageState>;

const templateCommand = { expectedTemplateRevision: Revision, idempotencyKey: IdempotencyKey };
const proposalCommand = { expectedProposalRevision: Revision, idempotencyKey: IdempotencyKey };
const proposalImageCommand = { ...proposalCommand, expectedImageRevision: ImageRevision };
const templateParams = object({ campaignId: Uuid, templateId: Uuid });
const templateFileParams = object({ campaignId: Uuid, templateId: Uuid, fileId: Uuid });
const proposalParams = object({ campaignId: Uuid, proposalId: Uuid });
const proposalFileParams = object({ campaignId: Uuid, proposalId: Uuid, fileId: Uuid });
const read = { access: "campaigns:read" } as const;
const write = { access: "campaigns:write" } as const;
const image = { status: 200, binary: true } as const;
const template = { status: 200, schema: CampaignTemplate } as const;
const imageState = { status: 200, schema: CampaignImageState } as const;
const upload = { bodyLimit: IMAGE_BODY_LIMIT, bucket: "upload" } as const;

export const campaignTemplateRoutes = {
  listCampaignTemplates: route({
    id: "listCampaignTemplates",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates",
    description: "List the campaign's templates that you may see. Archived ones are for GMs.",
    ...read,
    params: campaignParams,
    query: object({
      ...pageQuery(Cursor).properties,
      kind: Type.Optional(TemplateKindSchema),
      status: Type.Optional(Lifecycle),
    }),
    success: { status: 200, schema: CampaignTemplatePage },
  }),
  createCampaignTemplate: route({
    id: "createCampaignTemplate",
    method: "POST",
    path: "/campaigns/{campaignId}/item-templates",
    description:
      "Add a template: text only, or with the fields and actions of one of the system's. All players see it unless an audience says otherwise. For GMs.",
    ...write,
    params: campaignParams,
    body: object({
      kind: TemplateKindSchema,
      audience: Type.Optional(TemplateAudience),
      grants: Type.Optional(TemplateGrants),
      baseTemplateId: Type.Optional(DefinitionIdSchema),
      content: TemplateContentInput,
      idempotencyKey: IdempotencyKey,
    }),
    example: { kind: "item", content: { name: "Hooded lantern" }, idempotencyKey: "template-1" },
    success: { status: 201, schema: CampaignTemplate },
  }),
  listCampaignTemplateBases: route({
    id: "listCampaignTemplateBases",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates/bases",
    description: "List the system's templates that a campaign template can start from. For GMs.",
    ...read,
    params: campaignParams,
    success: { status: 200, schema: TemplateBases },
  }),
  previewCampaignTemplates: route({
    id: "previewCampaignTemplates",
    method: "POST",
    path: "/campaigns/{campaignId}/item-template-preview",
    description: "List the templates as a player sees them. For GMs.",
    ...read,
    params: campaignParams,
    body: object({ targetUserId: Uuid, ...pageQuery(Cursor).properties }),
    success: { status: 200, schema: CampaignTemplatePage },
  }),
  readCampaignTemplate: route({
    id: "readCampaignTemplate",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates/{templateId}",
    description: "Read a template that you may see.",
    ...read,
    params: templateParams,
    success: template,
  }),
  updateCampaignTemplate: route({
    id: "updateCampaignTemplate",
    method: "PATCH",
    path: "/campaigns/{campaignId}/item-templates/{templateId}",
    description: "Replace the content. Copies on sheets stay as they are. For GMs.",
    ...write,
    params: templateParams,
    body: object({ content: TemplateContentInput, ...templateCommand }),
    success: template,
  }),
  archiveCampaignTemplate: route({
    id: "archiveCampaignTemplate",
    method: "POST",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/archive",
    description: "Archive a template. It can no longer be placed; copies on sheets stay. For GMs.",
    ...write,
    params: templateParams,
    body: object(templateCommand),
    success: template,
  }),
  recoverCampaignTemplate: route({
    id: "recoverCampaignTemplate",
    method: "POST",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/recover",
    description: "Recover an archived template. For GMs.",
    ...write,
    params: templateParams,
    body: object(templateCommand),
    success: template,
  }),
  shareCampaignTemplate: route({
    id: "shareCampaignTemplate",
    method: "POST",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/sharing",
    description: "Set who sees a template. Only one that all players see can be placed on a sheet. For GMs.",
    ...write,
    params: templateParams,
    body: object({ audience: TemplateAudience, grants: TemplateGrants, ...templateCommand }),
    success: template,
  }),
  readCampaignTemplateImage: route({
    id: "readCampaignTemplateImage",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/image",
    description: "Read what a template's art is.",
    ...read,
    params: templateParams,
    success: imageState,
  }),
  setCampaignTemplateImage: route({
    id: "setCampaignTemplateImage",
    method: "PUT",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/image",
    description: "Upload or replace a template's art. For GMs.",
    ...write,
    params: templateParams,
    body: object({ ...templateCommand, ...imageUpload }),
    success: imageState,
    ...upload,
  }),
  removeCampaignTemplateImage: route({
    id: "removeCampaignTemplateImage",
    method: "DELETE",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/image",
    description: "Remove a template's art. For GMs.",
    ...write,
    params: templateParams,
    body: object(templateCommand),
    success: imageState,
  }),
  downloadCampaignTemplateImage: route({
    id: "downloadCampaignTemplateImage",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/image/{fileId}",
    description: "Download a template's art while it is current.",
    ...read,
    params: templateFileParams,
    success: image,
  }),
  downloadCampaignTemplateImageThumbnail: route({
    id: "downloadCampaignTemplateImageThumbnail",
    method: "GET",
    path: "/campaigns/{campaignId}/item-templates/{templateId}/image/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of a template's art while it is current.",
    ...read,
    params: templateFileParams,
    success: image,
  }),
} as const;

export const campaignProposalRoutes = {
  listItemProposals: route({
    id: "listItemProposals",
    method: "GET",
    path: "/campaigns/{campaignId}/item-proposals",
    description: "List suggestions: every one for GMs, your own for players.",
    ...read,
    params: campaignParams,
    query: object({ ...pageQuery(Cursor).properties, status: Type.Optional(ProposalStatus) }),
    success: { status: 200, schema: ProposalPage },
  }),
  submitItemProposal: route({
    id: "submitItemProposal",
    method: "POST",
    path: "/campaigns/{campaignId}/item-proposals",
    description: "Suggest a template to the GMs. For players.",
    ...write,
    params: campaignParams,
    body: object({ kind: TemplateKindSchema, content: ProposalContent, idempotencyKey: IdempotencyKey }),
    example: { kind: "item", content: { name: "Eel cloak" }, idempotencyKey: "suggestion-1" },
    success: { status: 201, schema: Proposal },
  }),
  readItemProposal: route({
    id: "readItemProposal",
    method: "GET",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}",
    description: "Read a suggestion.",
    ...read,
    params: proposalParams,
    success: { status: 200, schema: Proposal },
  }),
  approveItemProposal: route({
    id: "approveItemProposal",
    method: "POST",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/approve",
    description:
      "Make a template of a pending suggestion. With a picture, send the image revision you saw. For GMs.",
    ...write,
    params: proposalParams,
    body: object({ expectedImageRevision: Type.Optional(ImageRevision), ...proposalCommand }),
    success: { status: 200, schema: ProposalDecision },
  }),
  rejectItemProposal: route({
    id: "rejectItemProposal",
    method: "POST",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/reject",
    description: "Reject a pending suggestion, with a reason or without. For GMs.",
    ...write,
    params: proposalParams,
    body: object({
      expectedImageRevision: Type.Optional(ImageRevision),
      reason: Type.Optional(Type.String({ maxLength: 2000 })),
      ...proposalCommand,
    }),
    success: { status: 200, schema: ProposalDecision },
  }),
  readItemProposalImage: route({
    id: "readItemProposalImage",
    method: "GET",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/image",
    description: "Read what a suggestion's picture is.",
    ...read,
    params: proposalParams,
    success: imageState,
  }),
  setItemProposalImage: route({
    id: "setItemProposalImage",
    method: "PUT",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/image",
    description: "Upload or replace the picture of your pending suggestion.",
    ...write,
    params: proposalParams,
    body: object({ ...proposalImageCommand, ...imageUpload }),
    success: imageState,
    ...upload,
  }),
  removeItemProposalImage: route({
    id: "removeItemProposalImage",
    method: "DELETE",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/image",
    description: "Remove the picture of your pending suggestion.",
    ...write,
    params: proposalParams,
    body: object(proposalImageCommand),
    success: imageState,
  }),
  downloadItemProposalImage: route({
    id: "downloadItemProposalImage",
    method: "GET",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/image/{fileId}",
    description: "Download a suggestion's picture while it is current.",
    ...read,
    params: proposalFileParams,
    success: image,
  }),
  downloadItemProposalImageThumbnail: route({
    id: "downloadItemProposalImageThumbnail",
    method: "GET",
    path: "/campaigns/{campaignId}/item-proposals/{proposalId}/image/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of a suggestion's picture while it is current.",
    ...read,
    params: proposalFileParams,
    success: image,
  }),
} as const;
