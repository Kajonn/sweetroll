import type { DisplayList, MediaPage, Scene, ScenePage, SceneState } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, address, type CallOutput } from "../../api/call.ts";
import { untilCurrent, useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { type FogStroke, withStroke } from "../../scenes/fog.ts";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";

// The scenes of a campaign, their pictures and the displays that show them, as
// its GMs handle them.

export type SceneRow = ScenePage["scenes"][number];
export type Picture = MediaPage["images"][number];
export type SceneToken = Scene["tokens"][number];
export type Display = DisplayList["displays"][number];

export const MOST_AT_ONCE = 50;

export function useScenes() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["scenes"], (signal) =>
    allPages<SceneRow>(async (cursor) => {
      const query = { limit: MOST_AT_ONCE, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/scenes", input, { signal });
      return { items: page.scenes, nextCursor: page.nextCursor };
    }),
  );
}

export function usePictures() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["images"], (signal) =>
    allPages<Picture>(async (cursor) => {
      const query = { limit: MOST_AT_ONCE, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/images", input, { signal });
      return { items: page.images, nextCursor: page.nextCursor };
    }),
  );
}

/** The displays that may show something, the newest first. */
export function useDisplays() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["displays"], async (signal): Promise<readonly Display[]> => {
    const input = { params: { campaignId } };
    const { displays } = await call("GET /campaigns/{campaignId}/display-credentials", input, { signal });
    return displays.filter(({ revokedAt }) => revokedAt === null);
  });
}

/** Where a picture of the campaign is, the whole of it or a small copy. */
export const pictureAddress = (campaignId: string, fileId: string, size: "whole" | "small"): string =>
  address(`/campaigns/{campaignId}/images/{fileId}/${size === "small" ? "thumbnail" : "original"}`, {
    campaignId,
    fileId,
  });

/** Chooses the scene that the displays show, or `null` for none. */
export function useShow() {
  const { campaignId } = useCampaign();
  const show = useChange("PUT /campaigns/{campaignId}/shown-scene", {
    touches: [campaignKey(campaignId, "overview")],
  });
  return {
    show: (sceneId: string | null) => show.mutate({ params: { campaignId }, body: { sceneId } }),
    /** The scene that is asked for, while it is on its way. */
    asked: show.isPending ? show.variables.body.sceneId : undefined,
    error: show.error,
  };
}

export function useScene(sceneId: string) {
  const call = useCall();
  return useCampaignRead(["scene", sceneId], (signal) =>
    call("GET /scenes/{sceneId}", { params: { sceneId } }, { signal }),
  );
}

type SceneRoute =
  | "PATCH /scenes/{sceneId}"
  | "POST /scenes/{sceneId}/fog-edits"
  | "POST /scenes/{sceneId}/tokens"
  | "PATCH /scenes/{sceneId}/tokens/{tokenId}"
  | "DELETE /scenes/{sceneId}/tokens/{tokenId}";

export type SceneChange = {
  readonly route: SceneRoute;
  readonly tokenId?: string;
  readonly body?: object;
  /** What the fog gets with it. */
  readonly stroke?: FogStroke;
  /** After it was done, at once or when it was asked for again. */
  readonly onDone?: () => void;
  /** Whether it still means the same after what another GM did meanwhile. */
  readonly fits: (now: Scene) => boolean;
};

/** A change on its way. Asked for again it is the same one, which the server does once. */
type Attempt = { readonly change: SceneChange; revision?: number; key: string };
type Failed = { readonly error: unknown; readonly attempt: Attempt };

/** The scene after an answer, as long as nothing else happened in between. */
function after(before: Scene, answer: SceneState, stroke: FogStroke | undefined): Scene | undefined {
  if (answer.revision <= before.revision) return before;
  if (answer.revision > before.revision + 1) return undefined;
  if (answer.backgroundFileId !== before.backgroundFileId) return { ...answer, fog: [] };
  return { ...answer, fog: stroke ? withStroke(before.fog, stroke) : before.fog };
}

/**
 * Changes a scene, one change after the other in the order in which they were
 * asked for. When another GM changed something else meanwhile, a change is sent
 * again with what the scene is now.
 */
export function useSceneChanges(sceneId: string) {
  const call = useCall();
  const client = useQueryClient();
  const { campaignId } = useCampaign();
  const key = campaignKey(campaignId, "scene", sceneId);
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState<Failed>();
  const line = useRef<Promise<unknown>>(Promise.resolve());

  const known = () => client.getQueryData<Scene>(key);

  async function carryOut(attempt: Attempt): Promise<void> {
    const { route, tokenId, body, stroke, fits } = attempt.change;
    attempt.revision ??= known()?.revision ?? 0;
    const send = () => {
      const meta = { expectedSceneRevision: attempt.revision, idempotencyKey: attempt.key };
      const input = {
        params: { sceneId, ...(tokenId !== undefined && { tokenId }) },
        body: { ...body, ...meta },
      };
      // Every one of these routes takes these, besides what the change itself says.
      return call(route, input as never) as Promise<CallOutput<SceneRoute>>;
    };
    const renew = async () => {
      const now = await client.fetchQuery<Scene>({
        queryKey: key,
        queryFn: ({ signal }) => call("GET /scenes/{sceneId}", { params: { sceneId } }, { signal }),
        // What is here is known to be old.
        staleTime: 0,
      });
      if (now.revision === attempt.revision || !fits(now)) return false;
      attempt.revision = now.revision;
      attempt.key = crypto.randomUUID();
      return true;
    };
    const answer = await untilCurrent(send, renew);
    const before = known();
    const next = before && after(before, answer, stroke);
    if (next) client.setQueryData(key, next);
    else await client.invalidateQueries({ queryKey: key });
  }

  /** Whether it was done. What went wrong is in `failed`. */
  async function run(attempt: Attempt): Promise<boolean> {
    setBusy((count) => count + 1);
    setFailed(undefined);
    const done = line.current.then(() => carryOut(attempt));
    line.current = done.catch(() => {});
    try {
      await done;
      attempt.change.onDone?.();
      return true;
    } catch (error) {
      setFailed({ error, attempt });
      return false;
    } finally {
      setBusy((count) => count - 1);
    }
  }

  const passes = failed?.error instanceof ApiError && failed.error.passing;
  return {
    busy: busy > 0,
    change: (change: SceneChange) => run({ change, key: crypto.randomUUID() }),
    error: failed?.error,
    /** Sends what failed once more. Only when that can help. */
    again: failed && passes ? () => void run(failed.attempt) : undefined,
  };
}
