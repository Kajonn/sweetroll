import type { LibraryCharacter } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCall } from "../api/client.ts";
import { allPages } from "../api/pages.ts";
import { storedRead } from "../sync/stored-read.ts";
import { useStore } from "../sync/SyncContext.ts";

export const LIBRARY = ["library"];

/** The characters that someone plays, also without a network. */
export function useLibrary(lifecycle: LibraryCharacter["lifecycle"]) {
  const call = useCall();
  const openStore = useStore();
  return useQuery({
    queryKey: [...LIBRARY, lifecycle],
    queryFn: storedRead(openStore, (signal) =>
      allPages(async (cursor) => {
        const query = { lifecycle, limit: 100, ...(cursor !== undefined && { cursor }) };
        const page = await call("GET /characters/library", { query }, { signal });
        return { items: page.characters, nextCursor: page.nextCursor };
      }),
    ),
    // What was played last stands first.
    staleTime: 0,
  });
}

/** The characters with changes that have not reached the server. */
export function useUnsent() {
  const openStore = useStore();
  return useQuery({
    queryKey: ["unsent"],
    queryFn: async () => [...(await (await openStore()).unsent()).keys()],
    staleTime: 0,
  });
}
