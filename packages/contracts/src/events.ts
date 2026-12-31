import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { characterParams } from "./characters.ts";
import { literals, object, Revision, Uuid } from "./common.ts";
import { route } from "./route.ts";

// What changed while a client was looking. An event names the thing and its
// revision; the client reads the thing itself as it always does.

export const CHANGE_TYPES = [
  "campaign",
  "character",
  "content",
  "decks",
  "display",
  "image",
  "invitation",
  "physical_roll",
  "proposal",
  "roll",
  "scene",
  "template",
] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];

export const Change = object({
  type: literals(...CHANGE_TYPES),
  id: {
    ...Uuid,
    description: "What changed. For the scene that a campaign's displays show, it is the campaign.",
  },
  revision: Type.Union([Revision, Type.Null()], {
    description: "null when what changed has no revision, or something that belongs to it changed.",
  }),
  characterId: Type.Optional({ ...Uuid, description: "Whose roll it is." }),
});
export type Change = Static<typeof Change>;

/** What a stream of changes sends. */
export const changeEvents = {
  ready: object(
    {},
    "Changes may have been missed until now: read again what you show. Always the first event.",
  ),
  change: Change,
} as const;

const stream = { status: 200, events: changeEvents } as const;

export const eventRoutes = {
  streamCampaignEvents: route({
    id: "streamCampaignEvents",
    method: "GET",
    path: "/campaigns/{campaignId}/events",
    description:
      "Hear of changes in a campaign that you may see. The stream ends when your access changes; connect again and read what you show.",
    access: "campaigns:read",
    params: campaignParams,
    success: stream,
  }),
  streamCharacterEvents: route({
    id: "streamCharacterEvents",
    method: "GET",
    path: "/characters/{characterId}/events",
    description:
      "Hear of changes to a character that you may see. The stream ends when your access changes; connect again and read what you show.",
    access: "characters:read",
    params: characterParams,
    success: stream,
  }),
} as const;
