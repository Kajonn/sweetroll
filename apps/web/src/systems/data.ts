import type { System } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCall } from "../api/client.ts";
import { allPages } from "../api/pages.ts";

export const SYSTEMS = ["systems"];
export const systemKey = (systemId: string) => ["system", systemId];
export const extensionsKey = (systemId: string) => ["extensions", systemId];
export const extensionKey = (extensionId: string) => ["extension", extensionId];
/** What a version was made from. It never changes. */
export const versionKey = (versionId: string) => ["system-version", versionId];
export const STARTERS = ["starters"];

/** What a character can be made on. It changes when a version is published, shared or put away. */
export const RULES_TO_CHOOSE = ["creation-versions"];

/** The systems that someone made, the ones that are put away too. */
export function useSystems() {
  const call = useCall();
  return useQuery({
    queryKey: SYSTEMS,
    queryFn: ({ signal }) =>
      allPages<System>(async (cursor) => {
        const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
        const { systems, nextCursor } = await call("GET /systems", { query }, { signal });
        return { items: systems, nextCursor };
      }),
    staleTime: 0,
  });
}

/** One system of the person: its draft, its versions and what is wrong with the draft. */
export function useWorkspace(systemId: string) {
  const call = useCall();
  return useQuery({
    queryKey: systemKey(systemId),
    queryFn: ({ signal }) => call("GET /systems/{systemId}", { params: { systemId } }, { signal }),
    staleTime: 0,
  });
}

/** One extension of the person: its draft, its versions and what is wrong with the draft. */
export function useExtension(extensionId: string) {
  const call = useCall();
  return useQuery({
    queryKey: extensionKey(extensionId),
    queryFn: ({ signal }) => call("GET /extensions/{extensionId}", { params: { extensionId } }, { signal }),
    staleTime: 0,
  });
}
