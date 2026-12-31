import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { DateTime, nullable, object, Revision, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// Paired displays: a screen at the table that shows a scene as the players may
// see it. It has no account, only a credential of its own.

export const DisplayList = object({
  displays: Type.Array(
    object({ displayId: Uuid, campaignId: Uuid, revokedAt: nullable(DateTime), createdAt: DateTime }),
  ),
});
export type DisplayList = Static<typeof DisplayList>;

const Address = Type.String({ description: "Where to download the picture, under this API." });

export const ShownScene = object({
  sceneId: Uuid,
  sceneRevision: Revision,
  imageRevision: Type.Integer({
    minimum: 1,
    maximum: 2_147_483_647,
    description: "Changes with what the map shows, and not when only tokens move.",
  }),
  imageUrl: Address,
  tokens: Type.Array(
    object({
      tokenId: Uuid,
      label: Text,
      x: Type.Number(),
      y: Type.Number(),
      size: Type.Number(),
      imageUrl: nullable(Address),
    }),
    { description: "The visible tokens that stand in the open." },
  ),
});
export type ShownScene = Static<typeof ShownScene>;

const revoked = object({}, "The display may no longer show this. The last event of the stream.");
/** What the stream of one scene sends to a display. */
export const shownSceneEvents = { scene: ShownScene, revoked } as const;
/** What the stream of a display sends, whichever scene the campaign shows. */
export const displayEvents = {
  scene: ShownScene,
  nothing: object({}, "The campaign shows no scene now."),
  revoked,
} as const;

const shownParams = object({ displayId: Uuid, sceneId: Uuid });
const image = { status: 200, binary: true } as const;
const write = { access: "campaigns:write" } as const;

export const displayRoutes = {
  showScene: route({
    id: "showScene",
    method: "PUT",
    path: "/campaigns/{campaignId}/shown-scene",
    description: "Choose the scene that the campaign's displays show, or none. For GMs.",
    ...write,
    params: campaignParams,
    body: object({ sceneId: nullable(Uuid), idempotencyKey: Uuid }),
    success: { status: 200, schema: object({ sceneId: nullable(Uuid) }) },
  }),
  createDisplayCode: route({
    id: "createDisplayCode",
    method: "POST",
    path: "/campaigns/{campaignId}/display-codes",
    description: "Make a code that pairs one display within five minutes. For GMs.",
    ...write,
    params: campaignParams,
    success: {
      status: 201,
      schema: object({ code: Type.String({ description: "Enter it on the display. It works once." }) }),
    },
  }),
  listDisplays: route({
    id: "listDisplays",
    method: "GET",
    path: "/campaigns/{campaignId}/display-credentials",
    description: "List the displays that were paired, newest first. For GMs.",
    access: "campaigns:read",
    params: campaignParams,
    success: { status: 200, schema: DisplayList },
  }),
  revokeDisplay: route({
    id: "revokeDisplay",
    method: "POST",
    path: "/campaigns/{campaignId}/displays/{displayId}/revoke",
    description: "End a display's access. For GMs.",
    ...write,
    params: object({ campaignId: Uuid, displayId: Uuid }),
    success: { status: 200, schema: object({ displayId: Uuid }) },
  }),
  redeemDisplayCode: route({
    id: "redeemDisplayCode",
    method: "POST",
    path: "/displays/redeem",
    description: "Pair this screen with a campaign.",
    access: "anyone",
    body: object({ code: Type.String({ minLength: 1, maxLength: 64 }) }),
    success: {
      status: 200,
      schema: object({
        displayId: Uuid,
        secret: Type.String({ description: "Shown only once. The display sends it as X-Display-Secret." }),
      }),
    },
  }),
  streamDisplay: route({
    id: "streamDisplay",
    method: "GET",
    path: "/displays/{displayId}/events",
    description:
      "Get the scene that the campaign shows as players may see it, now and after every change, also when the GM shows another one.",
    access: "display",
    params: object({ displayId: Uuid }),
    success: { status: 200, events: displayEvents },
  }),
  streamShownScene: route({
    id: "streamShownScene",
    method: "GET",
    path: "/displays/{displayId}/scenes/{sceneId}/events",
    description: "Get one scene of the campaign as players may see it, now and after every change.",
    access: "display",
    params: shownParams,
    success: { status: 200, events: shownSceneEvents },
  }),
  downloadShownMap: route({
    id: "downloadShownMap",
    method: "GET",
    path: "/displays/{displayId}/scenes/{sceneId}/image",
    description: "Download the map with everything in the fog painted black.",
    access: "display",
    params: shownParams,
    query: object({ rev: Type.Integer({ minimum: 1, maximum: 2_147_483_647 }) }),
    success: image,
  }),
  downloadShownToken: route({
    id: "downloadShownToken",
    method: "GET",
    path: "/displays/{displayId}/scenes/{sceneId}/tokens/{tokenId}/image",
    description: "Download the picture of a visible token that stands in the open.",
    access: "display",
    params: object({ displayId: Uuid, sceneId: Uuid, tokenId: Uuid }),
    query: object({ file: Uuid }),
    success: image,
  }),
} as const;
