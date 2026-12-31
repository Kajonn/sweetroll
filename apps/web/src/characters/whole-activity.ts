import type { CharacterPlay } from "@sweetroll/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCall } from "../api/client.ts";
import { ACTIVITY, useFollowing } from "./activity.ts";

const PAGE = 50;

/** Reads a list in pages, from the newest event as far back as someone asks for. */
const pages = {
  initialPageParam: "",
  getNextPageParam: ({ nextCursor }: { nextCursor: string | null }) => nextCursor,
  // What happens while people play shows as soon as the list is open.
  staleTime: 0,
} as const;
const pageAt = (cursor: string) => ({ limit: PAGE, ...(cursor !== "" && { cursor }) });

/** Everything that happened to a character, as far back as someone asks for. */
export function useWholeActivity(character: CharacterPlay["character"]) {
  const call = useCall();
  const { characterId } = character;
  const query = useInfiniteQuery({
    queryKey: [...ACTIVITY, characterId, "whole"],
    queryFn: ({ signal, pageParam }) =>
      call(
        "GET /characters/{characterId}/activity",
        { params: { characterId }, query: pageAt(pageParam) },
        { signal },
      ),
    ...pages,
  });
  useFollowing(character, query.refetch);
  return query;
}

/** The same of every character that someone plays, as one list. */
export function usePlayedActivity() {
  const call = useCall();
  return useInfiniteQuery({
    queryKey: [...ACTIVITY, "played"],
    queryFn: ({ signal, pageParam }) =>
      call("GET /characters/activity", { query: pageAt(pageParam) }, { signal }),
    ...pages,
  });
}
