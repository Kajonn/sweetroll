import type { Change } from "@sweetroll/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { address, type Call } from "../api/call.ts";
import { useCall } from "../api/client.ts";
import { type Following, follow } from "../sync/follow.ts";
import { useWake } from "../sync/SyncContext.ts";

// What the screens of a campaign read. The server says when something changed,
// so nothing is read again without a reason. None of it is kept on the device.

export const CAMPAIGNS = ["campaigns"];
export const campaignKey = (campaignId: string, ...below: readonly string[]) => [
  "campaign",
  campaignId,
  ...below,
];

/** The reads that show something else after a change. The session hears of its characters itself. */
const TOUCHES: Readonly<Record<Change["type"], readonly string[]>> = {
  campaign: ["overview", "rules"],
  character: ["characters"],
  content: ["overview", "notes", "activity"],
  decks: ["decks"],
  display: ["overview", "displays"],
  image: ["images"],
  invitation: ["overview", "invitations"],
  physical_roll: [],
  proposal: ["overview", "proposals"],
  roll: ["activity"],
  scene: ["scenes"],
  template: ["overview", "items", "activity"],
};

/** A scene has its first revision when it is new, and only then there is one more of them. */
const touchedBy = ({ type, revision }: Change): readonly string[] =>
  type === "scene" && revision === 1 ? ["overview", ...TOUCHES.scene] : TOUCHES[type];

/** Several changes come at once, such as a roll with the cards that it took. */
const TOGETHER_MS = 50;
/** The answer to one's own change of a scene brings the same as a read, and comes about as soon. */
const ANSWER_MS = 250;

export type Listener = {
  /** Something changed. */
  onChange(change: Change): void;
  /** Changes may have been missed. */
  onBehind(): void;
};

export type Live = {
  /** The stream has started, or it does not come: what is read from now on misses nothing. */
  readonly ready: boolean;
  listen(listener: Listener): () => void;
};

const nothing = () => {};

/** Follows a campaign while one of its screens is open. */
export function useLive(campaignId: string): Live {
  const client = useQueryClient();
  const [ready, setReady] = useState(false);
  const [following, setFollowing] = useState<Following>();
  const [listeners] = useState(() => new Set<Listener>());
  useEffect(() => {
    const touched = new Set<string>();
    const scenes = new Set<ReturnType<typeof setTimeout>>();
    /** Reads a scene again that someone else changed, with all its fog. */
    const readScene = (sceneId: string, revision: number | null) => {
      const queryKey = campaignKey(campaignId, "scene", sceneId);
      const timer = setTimeout(() => {
        scenes.delete(timer);
        const have = client.getQueryData<{ revision: number }>(queryKey)?.revision;
        if (have !== undefined && have < (revision ?? 0)) void client.invalidateQueries({ queryKey });
      }, ANSWER_MS);
      scenes.add(timer);
    };
    let soon: ReturnType<typeof setTimeout> | undefined;
    const following = follow({
      url: address("/campaigns/{campaignId}/events", { campaignId }),
      onBehind() {
        void client.invalidateQueries({ queryKey: campaignKey(campaignId) });
        setReady(true);
        for (const { onBehind } of listeners) onBehind();
      },
      onChange(change) {
        for (const area of touchedBy(change)) touched.add(area);
        if (change.type === "scene") readScene(change.id, change.revision);
        soon ??= setTimeout(() => {
          soon = undefined;
          for (const area of touched)
            void client.invalidateQueries({ queryKey: campaignKey(campaignId, area) });
          touched.clear();
        }, TOGETHER_MS);
        for (const { onChange } of listeners) onChange(change);
      },
    });
    setFollowing(following);
    return () => {
      following.stop();
      clearTimeout(soon);
      for (const timer of scenes) clearTimeout(timer);
    };
  }, [campaignId, client, listeners]);
  useWake(following?.wake ?? nothing);
  const [listen] = useState(() => (listener: Listener) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  });
  return { ready, listen };
}

/** A read that stays right for as long as the campaign is followed. */
export function useLiveRead<Answer>(
  { campaignId, ready }: { campaignId: string; ready: boolean },
  below: readonly string[],
  read: (signal: AbortSignal) => Promise<Answer>,
) {
  return useQuery({
    queryKey: campaignKey(campaignId, ...below),
    queryFn: ({ signal }) => read(signal),
    enabled: ready,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export const readOverview = (call: Call, campaignId: string, signal: AbortSignal) =>
  call("GET /campaigns/{campaignId}/overview", { params: { campaignId } }, { signal });

export function useOverview(campaignId: string, ready: boolean) {
  const call = useCall();
  return useLiveRead({ campaignId, ready }, ["overview"], (signal) => readOverview(call, campaignId, signal));
}
