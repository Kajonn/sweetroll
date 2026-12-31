import { type Static, Type } from "@sinclair/typebox";

import { ClaimableCharacterPage } from "./campaign-characters.ts";
import { Campaign, campaignParams, Member } from "./campaigns.ts";
import { CharacterPlay } from "./character-rolls.ts";
import { CreationOptions } from "./characters.ts";
import { Cursor, DateTime, nullable, object, pageQuery, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// What the screens of a campaign show, each in one read.

const { role, generation } = Member.properties;
const Count = Type.Integer({ minimum: 0 });

/** The rules, the people and how much there is of everything. */
export const CampaignOverview = object({
  campaign: Campaign,
  you: object({ userId: Uuid, role, generation }),
  rules: CharacterPlay.properties.rules,
  people: Type.Array(object({ userId: Uuid, name: nullable(Text), role, generation }), {
    description: "Who is in the campaign now: the owner, the co-GMs and the players, each by name.",
  }),
  offered: Type.Array(ClaimableCharacterPage.properties.characters.items, {
    description: "The characters that a GM offers you.",
  }),
  items: { ...Count, description: "The campaign items that you see." },
  proposals: { ...Count, description: "Those that wait for a decision: all of them for a GM, else yours." },
  prepared: nullable(
    object(
      {
        characters: Count,
        played: { ...Count, description: "The characters that a member plays." },
        notes: Count,
        sharedNotes: { ...Count, description: "The notes that at least some players read." },
        scenes: Count,
        shownSceneId: { ...nullable(Uuid), description: "The scene that the displays show." },
        latestSceneId: { ...nullable(Uuid), description: "The newest scene." },
        displays: Count,
        invitations: { ...Count, description: "The invitations that can still be accepted." },
        invitationsUntil: nullable(DateTime),
      },
      "Only for GMs.",
    ),
  ),
});
export type CampaignOverview = Static<typeof CampaignOverview>;

// The characters of a campaign have these in common, so they are told once.
const {
  rules: _rules,
  campaignName: _name,
  decks,
  applicableRolls: _rolls,
  ...own
} = CharacterPlay.properties;

/** The characters of a campaign as they are played. */
export const CampaignSession = object({
  characters: Type.Array(object(own)),
  decks,
  nextCursor: nullable(Cursor),
});
export type CampaignSession = Static<typeof CampaignSession>;

/** What a new character of a campaign can be made from. */
const { id, label, kind, presets } = CreationOptions.properties.entities.items.properties;
export const CampaignCreationOptions = object({
  entities: Type.Array(object({ id, label, kind, presets })),
});
export type CampaignCreationOptions = Static<typeof CampaignCreationOptions>;

export const campaignScreenRoutes = {
  readCampaignOverview: route({
    id: "readCampaignOverview",
    method: "GET",
    path: "/campaigns/{campaignId}/overview",
    description: "Read a campaign with its rules, its people and how much is in it.",
    access: "campaigns:read",
    params: campaignParams,
    success: { status: 200, schema: CampaignOverview },
  }),
  readCampaignSession: route({
    id: "readCampaignSession",
    method: "GET",
    path: "/campaigns/{campaignId}/session",
    description:
      "Read the characters that are not archived as their sheets show them, the oldest first: every one for GMs, the ones you control for players.",
    access: ["campaigns:read", "characters:read"],
    params: campaignParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CampaignSession },
  }),
  readCampaignCreationOptions: route({
    id: "readCampaignCreationOptions",
    method: "GET",
    path: "/campaigns/{campaignId}/creation-options",
    description:
      "Read what a character of the campaign can be, with the ready-made ones. For every member, whoever may use the system elsewhere.",
    access: "campaigns:read",
    params: campaignParams,
    success: { status: 200, schema: CampaignCreationOptions },
  }),
} as const;
