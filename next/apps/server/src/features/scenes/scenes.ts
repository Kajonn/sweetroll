import { randomUUID } from "node:crypto";
import type { FogStroke, Scene, SceneState } from "@sweetroll/contracts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  type Rejection,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import type { After } from "../../platform/pages.ts";
import { campaignRights, isGm } from "../../policy/campaigns.ts";
import { changedForGms } from "../campaigns/changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "../campaigns/commands.ts";
import { type OpenCampaign, openCampaign } from "../campaigns/records.ts";
import type { CharacterServices } from "../characters/services.ts";
import { notFound } from "../systems/services.ts";
import { coverAll, revealedAfter } from "./fog.ts";
import {
  type FogChange,
  hasCampaignImage,
  holdScene,
  isRevealed,
  listScenes,
  type OpenScene,
  openCampaignOf,
  readWholeScene,
  type SceneRecord,
  saveScene,
  sceneJson,
  type TokenRecord,
  wholeSceneJson,
} from "./records.ts";

// Scenes, for the GMs of a campaign. For a player a scene does not exist: what
// the table sees of it is up to the paired displays.

const MAX_TOKENS = 200;
const MAX_DABS = 50_000;

const missing = reject("not_found", "Not found.");

const sceneChanged = (scene: SceneRecord) => changedForGms(scene, "scene", scene.sceneId, scene.revision);

type CreateScene = OnCampaign & { readonly backgroundFileId: string };
type NewScene = { readonly request: CreateScene; readonly sceneId: string };
type Creating = OpenCampaign & { readonly hasImage: boolean };

const createFeature: Feature<NewScene, Creating, SceneRecord, SceneState> = {
  ...inCampaign,
  kind: "scene.create",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    const open = await openCampaign(tx, principal, request.campaignId, "shared");
    if (open === undefined) return undefined;
    const { campaignId } = open.campaign;
    return { ...open, hasImage: await hasCampaignImage(tx, campaignId, request.backgroundFileId) };
  },
  decide(open, { request, sceneId }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (!open.hasImage) return missing;
    const { campaignId } = open.campaign;
    const scene: SceneRecord = {
      sceneId,
      campaignId,
      backgroundFileId: request.backgroundFileId.toLowerCase(),
      revision: 1,
      imageRevision: 1,
      dabs: 0,
      tokens: [],
    };
    return {
      ok: true,
      change: scene,
      result: sceneJson(scene),
      ...campaignTrace(campaignId, "scene_created", { sceneId }),
      announce: [sceneChanged(scene)],
    };
  },
  save: (tx, _open, scene) => saveScene(tx, undefined, scene),
};

export const createScene = (
  { kernel }: CharacterServices,
  principal: Principal,
  request: CreateScene,
  meta: CommandMeta,
): Promise<CommandResult<SceneState>> =>
  runCommand(kernel, createFeature, principal, { request, sceneId: randomUUID() }, meta);

type OnScene = { readonly sceneId: string };
export type ChangeScene = OnScene &
  (
    | { readonly command: "background"; readonly backgroundFileId: string }
    | { readonly command: "fog"; readonly op: FogStroke }
    | ({ readonly command: "place" } & Pick<
        TokenRecord,
        "label" | "x" | "y" | "size" | "visible" | "imageFileId"
      >)
    | { readonly command: "move"; readonly tokenId: string; readonly x: number; readonly y: number }
    | { readonly command: "remove"; readonly tokenId: string }
  );
type Changing = { readonly request: ChangeScene; readonly newId: string };
type WithScene = OpenScene & {
  /** Whether the campaign has the image that the command names, if it names one. */
  readonly hasImage: boolean;
  /** Whether the place that the command names stands in the open. */
  readonly revealed: boolean;
};
type Changed = { readonly scene: SceneRecord; readonly fog?: FogChange };

/** The scene after a command, or why it cannot be done. */
function changeOf(
  { scene, hasImage, revealed }: WithScene,
  { request, newId }: Changing,
): Rejection | { ok: true; change: Changed } {
  const revision = scene.revision + 1;
  const { tokens } = scene;
  const done = (more: Partial<SceneRecord>, fog?: FogChange) => ({
    ok: true as const,
    change: { scene: { ...scene, ...more, revision }, ...(fog && { fog }) },
  });
  switch (request.command) {
    case "background": {
      if (!hasImage) return missing;
      const backgroundFileId = request.backgroundFileId.toLowerCase();
      if (backgroundFileId === scene.backgroundFileId) return done({});
      // What was drawn for one map does not fit another, and could reveal what it should not.
      const imageRevision = scene.imageRevision + 1;
      return done({ backgroundFileId, imageRevision, dabs: 0, tokens: [] }, { clear: true });
    }
    case "fog": {
      const whole = coverAll(request.op);
      const stroke = whole ? { ...request.op, runs: [whole] } : request.op;
      const dabs = stroke.runs.length + (whole ? 0 : scene.dabs);
      if (dabs > MAX_DABS) {
        return reject(
          "too_large",
          "The fog of this scene has too many strokes. Reveal or conceal the whole scene first.",
        );
      }
      const seen = tokens.map((token) => {
        const after = revealedAfter(stroke, token, token.revealed);
        return after === token.revealed ? token : { ...token, revealed: after };
      });
      const imageRevision = scene.imageRevision + 1;
      return done({ imageRevision, dabs, tokens: seen }, { clear: whole !== undefined, stroke });
    }
    case "place": {
      if (!hasImage) return missing;
      if (tokens.length >= MAX_TOKENS) {
        return reject("too_large", `A scene has room for ${MAX_TOKENS} tokens.`);
      }
      const { x, y, size, visible, imageFileId } = request;
      const label = request.label.trim();
      if (label === "") return reject("bad_request", "Give the token a label.");
      const token = { tokenId: newId, label, x, y, size, visible, imageFileId, placed: revision, revealed };
      return done({ tokens: [...tokens, token] });
    }
    case "move": {
      const { x, y } = request;
      const tokenId = request.tokenId.toLowerCase();
      if (!tokens.some((token) => token.tokenId === tokenId)) return missing;
      return done({
        tokens: tokens.map((token) => (token.tokenId === tokenId ? { ...token, x, y, revealed } : token)),
      });
    }
    case "remove": {
      const tokenId = request.tokenId.toLowerCase();
      const rest = tokens.filter((token) => token.tokenId !== tokenId);
      return rest.length === tokens.length ? missing : done({ tokens: rest });
    }
  }
}

const changeFeature: Feature<Changing, WithScene, Changed, SceneState> = {
  scope: "campaigns:write",
  replay: "while_allowed",
  kind: "scene.change",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    const open = await holdScene(tx, principal, request.sceneId);
    if (open === undefined) return undefined;
    const { scene } = open;
    const { command } = request;
    const image =
      command === "background" ? request.backgroundFileId : command === "place" ? request.imageFileId : null;
    const point = command === "place" || command === "move" ? request : undefined;
    return {
      ...open,
      hasImage: image === null || (await hasCampaignImage(tx, scene.campaignId, image)),
      revealed: point !== undefined && (await isRevealed(tx, scene.sceneId, point)),
    };
  },
  canAccess: (principal, { seat }) => campaignRights(principal, seat.role).run,
  revision: ({ scene }) => scene.revision,
  decide(open, command) {
    const refused = refuseClosed(open);
    if (refused !== undefined) return refused;
    const changed = changeOf(open, command);
    if (!changed.ok) return changed;
    const { scene } = changed.change;
    const { sceneId, campaignId } = scene;
    return {
      ...changed,
      result: sceneJson(scene),
      ...(command.request.command === "background" &&
        campaignTrace(campaignId, "scene_background_replaced", { sceneId })),
      announce: [sceneChanged(scene)],
    };
  },
  save: (tx, { scene }, change) => saveScene(tx, scene, change.scene, change.fog),
};

export const changeScene = (
  { kernel }: CharacterServices,
  principal: Principal,
  request: ChangeScene,
  meta: CommandMeta,
): Promise<CommandResult<SceneState>> =>
  runCommand(kernel, changeFeature, principal, { request, newId: randomUUID() }, meta);

export async function readScene(
  tx: Queryable,
  principal: Principal,
  { sceneId }: OnScene,
): Promise<CommandResult<Scene>> {
  const open = await openCampaignOf(tx, principal, sceneId);
  if (open === undefined || !isGm(open.seat.role) || !campaignRights(principal, open.seat.role).read) {
    return notFound;
  }
  const whole = await readWholeScene(tx, sceneId);
  return whole === undefined ? notFound : { ok: true, replayed: false, result: wholeSceneJson(whole) };
}

export async function listCampaignScenes(
  tx: Queryable,
  principal: Principal,
  { campaignId }: OnCampaign,
  page: After,
): Promise<CommandResult<Awaited<ReturnType<typeof listScenes>>>> {
  const entered = await enterCampaign(tx, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const result = await listScenes(tx, entered.result.campaign.campaignId, page);
  return { ok: true, replayed: false, result };
}
