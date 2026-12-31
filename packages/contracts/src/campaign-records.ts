import { RollResultV1Schema } from "@sweetroll/rules/documents";
import { DefinitionIdSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { campaignCommand, campaignParams } from "./campaigns.ts";
import { Roll } from "./character-rolls.ts";
import {
  ChangeDirection,
  Composition,
  CompositionChange,
  CompositionOptions,
  VersionChangeReport,
} from "./compositions.ts";
import {
  Cursor,
  DateTime,
  IdempotencyKey,
  nullable,
  object,
  pageQuery,
  Revision,
  Text,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";

// What happened in a campaign, its export, and the rules it is played with.

export const CampaignActivity = object({
  events: Type.Array(
    object({
      eventId: Uuid,
      kind: Text,
      actorId: Uuid,
      actorName: nullable(Text),
      sourceContentId: nullable(Uuid),
      noteTitle: nullable(Text),
      sourceRollId: nullable(Uuid),
      roll: Type.Optional(Roll),
      character: Type.Union([object({ characterId: Uuid, name: Text }), Type.Null()], {
        description: "Whose roll it is.",
      }),
      action: Type.Union(
        [object({ name: Text, item: nullable(object({ entryId: Uuid, name: Text })) }), Type.Null()],
        { description: "What was rolled, by its names on the sheet at that time." },
      ),
      requestId: Text,
      occurredAt: DateTime,
    }),
  ),
  nextCursor: nullable(Cursor),
});
export type CampaignActivity = Static<typeof CampaignActivity>;

const { audience, expression, breakdown, dice, bindings, total, output, push } =
  RollResultV1Schema.properties;
const Record = Type.Object({}, { additionalProperties: true });

export const CampaignExport = object({
  exportVersion: Type.Literal(1),
  campaign: Record,
  members: Type.Array(Record),
  content: Type.Array(Record),
  activity: Type.Array(Record),
  rolls: Type.Array(
    object({
      rollId: Uuid,
      characterId: Uuid,
      actorId: Uuid,
      actionId: DefinitionIdSchema,
      audience,
      expression,
      breakdown,
      breakdownText: Text,
      dice,
      bindings,
      total,
      output,
      push,
      targetCharacterId: Type.Optional(Uuid),
      respondsTo: Type.Optional(Uuid),
      occurredAt: DateTime,
    }),
  ),
  templates: Type.Optional(Type.Array(Record)),
  proposals: Type.Optional(Type.Array(Record)),
});
export type CampaignExport = Static<typeof CampaignExport>;

export const CampaignCompositionCheck = object({
  revision: Revision,
  direction: ChangeDirection,
  change: CompositionChange,
  fromVersionId: Uuid,
  toVersionId: Uuid,
  from: Composition,
  to: Composition,
  ok: Type.Boolean(),
  characters: Type.Array(
    object({ characterId: Uuid, name: Text, ok: Type.Boolean(), report: VersionChangeReport }),
  ),
  templates: Type.Array(
    object({
      templateId: Uuid,
      name: Text,
      ok: Type.Boolean(),
      blockers: Type.Array(object({ code: Text, message: Text, definitionId: Type.Optional(Text) })),
    }),
  ),
});
export type CampaignCompositionCheck = Static<typeof CampaignCompositionCheck>;

export const CampaignCompositionResult = object({
  campaignId: Uuid,
  revision: Revision,
  systemVersionId: Uuid,
});
export type CampaignCompositionResult = Static<typeof CampaignCompositionResult>;

const read = { access: "campaigns:read" } as const;

export const campaignRecordRoutes = {
  listCampaignActivity: route({
    id: "listCampaignActivity",
    method: "GET",
    path: "/campaigns/{campaignId}/activity",
    description: "Read what happened in the campaign as far as you may see it, the latest first.",
    ...read,
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CampaignActivity },
  }),
  exportCampaign: route({
    id: "exportCampaign",
    method: "POST",
    path: "/campaigns/{campaignId}/exports",
    description: "Export the campaign's records. Private notes and rolls of others are left out. For GMs.",
    ...read,
    params: campaignParams,
    body: object({ idempotencyKey: IdempotencyKey }),
    success: { status: 200, schema: CampaignExport },
  }),
} as const;

export const campaignCompositionRoutes = {
  readCampaignCompositionOptions: route({
    id: "readCampaignCompositionOptions",
    method: "GET",
    path: "/campaigns/{campaignId}/composition-options",
    description:
      "Read the campaign's rules, the rules it can go back to, later versions, and extensions it can add. For GMs.",
    ...read,
    params: campaignParams,
    success: { status: 200, schema: CompositionOptions },
  }),
  checkCampaignComposition: route({
    id: "checkCampaignComposition",
    method: "POST",
    path: "/campaigns/{campaignId}/composition-check",
    description:
      "Try one change of rules, or going back, on the campaign, its characters and its templates without saving it. For GMs.",
    ...read,
    params: campaignParams,
    body: object({ target: Composition }),
    success: { status: 200, schema: CampaignCompositionCheck },
  }),
  changeCampaignComposition: route({
    id: "changeCampaignComposition",
    method: "POST",
    path: "/campaigns/{campaignId}/composition",
    description:
      "Change the rules of the campaign with its characters and templates, or go back. One that cannot follow stops them all. For GMs.",
    access: "campaigns:write",
    params: campaignParams,
    body: object({ target: Composition, ...campaignCommand }),
    success: { status: 200, schema: CampaignCompositionResult },
  }),
} as const;
