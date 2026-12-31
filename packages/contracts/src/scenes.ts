import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { literals, nullable, object, Revision, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// Scenes: a map with fog and tokens, for the GMs of a campaign. Places are
// parts of the map's width and height, so they fit a picture of any size.

const Place = Type.Number({ minimum: 0, maximum: 1 });

export const FogStroke = object({
  mode: literals("reveal", "conceal"),
  runs: Type.Array(object({ x: Place, y: Place, r: Type.Number({ exclusiveMinimum: 0 }) }), {
    minItems: 1,
    maxItems: 512,
  }),
});
export type FogStroke = Static<typeof FogStroke>;

const token = {
  label: Type.String({ minLength: 1, maxLength: 256 }),
  x: Place,
  y: Place,
  size: Type.Number({ exclusiveMinimum: 0, maximum: 1 }),
  visible: Type.Boolean(),
  imageFileId: nullable(Uuid),
};

const name = { ...Text, description: "The name of its picture." };

const scene = {
  sceneId: Uuid,
  campaignId: Uuid,
  revision: Revision,
  backgroundFileId: Uuid,
  name,
  tokens: Type.Array(
    object({
      tokenId: Uuid,
      label: Text,
      x: Type.Number(),
      y: Type.Number(),
      size: Type.Number(),
      visible: Type.Boolean(),
      imageFileId: nullable(Uuid),
    }),
  ),
};
/** What a command on a scene answers. */
export const SceneState = object(scene, "The scene without its fog.");
export type SceneState = Static<typeof SceneState>;
export const Scene = object({ ...scene, fog: Type.Array(FogStroke) });
export type Scene = Static<typeof Scene>;

export const ScenePage = object({
  scenes: Type.Array(object({ sceneId: Uuid, backgroundFileId: Uuid, name, revision: Revision })),
  nextCursor: nullable(Uuid),
});
export type ScenePage = Static<typeof ScenePage>;

const sceneParams = object({ sceneId: Uuid });
const tokenParams = object({ sceneId: Uuid, tokenId: Uuid });
const change = { expectedSceneRevision: Revision, idempotencyKey: Uuid };
const read = { access: "campaigns:read" } as const;
const write = { access: "campaigns:write" } as const;
const changed = { status: 200, schema: SceneState } as const;

export const sceneRoutes = {
  listScenes: route({
    id: "listScenes",
    method: "GET",
    path: "/campaigns/{campaignId}/scenes",
    description: "List the campaign's scenes, newest first. For GMs.",
    ...read,
    params: campaignParams,
    query: object({
      limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
      cursor: Type.Optional(Uuid),
    }),
    success: { status: 200, schema: ScenePage },
  }),
  createScene: route({
    id: "createScene",
    method: "POST",
    path: "/campaigns/{campaignId}/scenes",
    description: "Make a scene of one of the campaign's pictures. All of it starts in the fog. For GMs.",
    ...write,
    params: campaignParams,
    body: object({ backgroundFileId: Uuid, idempotencyKey: Uuid }),
    success: { status: 201, schema: SceneState },
  }),
  readScene: route({
    id: "readScene",
    method: "GET",
    path: "/scenes/{sceneId}",
    description: "Read a scene with its fog and tokens. For GMs.",
    ...read,
    params: sceneParams,
    success: { status: 200, schema: Scene },
  }),
  replaceSceneBackground: route({
    id: "replaceSceneBackground",
    method: "PATCH",
    path: "/scenes/{sceneId}",
    description: "Show another picture. Another picture starts without tokens and all in the fog. For GMs.",
    ...write,
    params: sceneParams,
    body: object({ backgroundFileId: Uuid, ...change }),
    success: changed,
  }),
  editSceneFog: route({
    id: "editSceneFog",
    method: "POST",
    path: "/scenes/{sceneId}/fog-edits",
    description: "Reveal or conceal what a stroke covers. For GMs.",
    ...write,
    params: sceneParams,
    body: object({ op: FogStroke, ...change }),
    success: changed,
  }),
  placeSceneToken: route({
    id: "placeSceneToken",
    method: "POST",
    path: "/scenes/{sceneId}/tokens",
    description: "Put a token on a scene. For GMs.",
    ...write,
    params: sceneParams,
    body: object({ ...token, ...change }),
    success: changed,
  }),
  moveSceneToken: route({
    id: "moveSceneToken",
    method: "PATCH",
    path: "/scenes/{sceneId}/tokens/{tokenId}",
    description: "Move a token. For GMs.",
    ...write,
    params: tokenParams,
    body: object({ x: Place, y: Place, ...change }),
    success: changed,
  }),
  removeSceneToken: route({
    id: "removeSceneToken",
    method: "DELETE",
    path: "/scenes/{sceneId}/tokens/{tokenId}",
    description: "Take a token off a scene. For GMs.",
    ...write,
    params: tokenParams,
    body: object(change),
    success: changed,
  }),
} as const;
