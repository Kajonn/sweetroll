import type { CharacterActivity, CharacterPlay } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useCall } from "../api/client.ts";
import { storedRead } from "../sync/stored-read.ts";
import { useStore } from "../sync/SyncContext.ts";

export type ActivityEvent = CharacterActivity["events"][number];

export const ACTIVITY = ["activity"];
const LATEST = 20;

/** The last things that happened to a character, also without a network. */
export function useLatestActivity(character: CharacterPlay["character"]) {
  const call = useCall();
  const openStore = useStore();
  const { characterId } = character;
  const { refetch, ...query } = useQuery({
    queryKey: [...ACTIVITY, characterId],
    queryFn: storedRead(openStore, async (signal) => {
      const input = { params: { characterId }, query: { limit: LATEST } };
      return (await call("GET /characters/{characterId}/activity", input, { signal })).events;
    }),
  });
  useFollowing(character, refetch);
  return query;
}

/**
 * Reads again when something happened. `character` is new with every read of
 * the sheet, which follows whatever happens to it, also a roll that leaves
 * the revision as it is.
 */
export function useFollowing(character: CharacterPlay["character"], refetch: () => Promise<unknown>): void {
  const read = useRef(character);
  useEffect(() => {
    if (read.current === character) return;
    read.current = character;
    void refetch();
  }, [character, refetch]);
}
