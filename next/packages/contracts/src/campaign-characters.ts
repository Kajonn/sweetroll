import { DefinitionIdSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { campaignCommand, campaignParams } from "./campaigns.ts";
import { CharacterSheet } from "./characters.ts";
import {
  Cursor,
  DateTime,
  FieldValues,
  IdempotencyKey,
  Name,
  nullable,
  object,
  pageQuery,
  Revision,
  Text,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";
import { Lifecycle } from "./systems.ts";

// The characters of a campaign: who plays them, and how they come and go.

export const CampaignCharacterPage = object({
  characters: Type.Array(
    object({
      characterId: Uuid,
      campaignId: Uuid,
      name: Text,
      entityDefinitionId: DefinitionIdSchema,
      systemVersionId: Uuid,
      revision: Revision,
      lifecycle: Lifecycle,
      placementGeneration: Type.Integer({ minimum: 0 }),
      controllers: Type.Array(Uuid),
      broughtBy: Type.Union([Uuid, Type.Null()], {
        description: "Who brought it in, keeps control of it and gets it back when they leave.",
      }),
      offeredTo: Type.Array(Uuid, {
        description: "Members to whom it is offered and who have not taken it over. For GMs; else empty.",
      }),
      portraitFileId: Type.Union([Uuid, Type.Null()], { description: "The picture; null when it has none." }),
      updatedAt: DateTime,
    }),
  ),
  nextCursor: nullable(Cursor),
});
export type CampaignCharacterPage = Static<typeof CampaignCharacterPage>;

export const ClaimableCharacterPage = object({
  characters: Type.Array(object({ characterId: Uuid, name: Text, revision: Revision, lifecycle: Lifecycle })),
  nextCursor: nullable(Cursor),
});
export type ClaimableCharacterPage = Static<typeof ClaimableCharacterPage>;

export const UserIds = Type.Array(Uuid, { maxItems: 100, uniqueItems: true });

const placement = {
  expectedCampaignRevision: Revision,
  expectedCharacterRevision: Revision,
  idempotencyKey: IdempotencyKey,
};
const placementParams = object({ campaignId: Uuid, characterId: Uuid });
const read = { access: "campaigns:read" } as const;
/** These change a character and its campaign, and answer the sheet. */
const place = { access: ["campaigns:write", "characters:write"] } as const;

export const campaignCharacterRoutes = {
  listCampaignCharacters: route({
    id: "listCampaignCharacters",
    method: "GET",
    path: "/campaigns/{campaignId}/characters",
    description: "List the characters in the campaign: every one for GMs, the ones you control for players.",
    ...read,
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CampaignCharacterPage },
  }),
  createCampaignCharacter: route({
    id: "createCampaignCharacter",
    method: "POST",
    path: "/campaigns/{campaignId}/characters",
    description:
      "Create a character that belongs to the campaign, on its rules. A player controls what they make; a GM names who controls it, or nobody.",
    ...place,
    params: campaignParams,
    body: object({
      name: Name,
      entityDefinitionId: DefinitionIdSchema,
      initialValues: Type.Optional(FieldValues),
      presetId: Type.Optional(DefinitionIdSchema),
      controllerUserIds: Type.Optional(UserIds),
      ...campaignCommand,
    }),
    example: {
      name: "Silt",
      entityDefinitionId: "character",
      expectedCampaignRevision: 4,
      idempotencyKey: "npc-1",
    },
    success: { status: 201, schema: CharacterSheet },
  }),
  listClaimableCharacters: route({
    id: "listClaimableCharacters",
    method: "GET",
    path: "/campaigns/{campaignId}/claimable-characters",
    description: "List the characters that a GM offers you.",
    ...read,
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: ClaimableCharacterPage },
  }),
  assignCampaignCharacter: route({
    id: "assignCampaignCharacter",
    method: "POST",
    path: "/campaigns/{campaignId}/characters/{characterId}/assign",
    description:
      "Set who controls a character, and offer it to other members. Whoever brought it keeps control. For GMs.",
    ...place,
    params: placementParams,
    body: object({
      controllerUserIds: UserIds,
      designateClaimants: Type.Optional(UserIds),
      ...placement,
    }),
    success: { status: 200, schema: CharacterSheet },
  }),
  claimCampaignCharacter: route({
    id: "claimCampaignCharacter",
    method: "POST",
    path: "/campaigns/{campaignId}/characters/{characterId}/claim",
    description: "Take control of a character that a GM offers you.",
    ...place,
    params: placementParams,
    body: object(placement),
    success: { status: 200, schema: CharacterSheet },
  }),
  adoptCampaignCharacter: route({
    id: "adoptCampaignCharacter",
    method: "POST",
    path: "/campaigns/{campaignId}/characters/{characterId}/adopt",
    description:
      "Bring your own character on the campaign's exact version into the campaign. It goes home when you leave.",
    ...place,
    params: placementParams,
    body: object({
      ...placement,
      acknowledgedDisclosure: Type.Boolean({
        description:
          "You know that GMs can read and change the sheet, and that it comes back to you with what they changed.",
      }),
    }),
    success: { status: 200, schema: CharacterSheet },
  }),
} as const;
