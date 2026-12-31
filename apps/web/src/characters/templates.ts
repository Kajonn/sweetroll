import type { CharacterPlay } from "@sweetroll/contracts";
import { useQuery } from "@tanstack/react-query";
import { useCall } from "../api/client.ts";
import { storedRead } from "../sync/stored-read.ts";
import { useStore } from "../sync/SyncContext.ts";
import type { Template } from "./sheet/entries.ts";

type Kept = { readonly rules: string; readonly templates: readonly Template[] };

/**
 * The items that a character can have. The sheet takes what the device kept,
 * and asks the server only when the rules became others; `latest` always asks,
 * since a campaign gets new items while people play.
 */
export function useTemplates(
  { characterId, systemVersionId, extensions }: CharacterPlay["character"],
  { enabled = true, latest = false }: { enabled?: boolean; latest?: boolean } = {},
) {
  const call = useCall();
  const openStore = useStore();
  const rules = [systemVersionId, ...extensions.map(({ versionId }) => versionId)].join(" ");
  const read = async (signal: AbortSignal): Promise<Kept> => {
    const input = { params: { characterId } };
    const { templates } = await call("GET /characters/{characterId}/templates", input, { signal });
    return { rules, templates };
  };
  return useQuery({
    queryKey: ["templates", characterId, rules],
    queryFn: storedRead(openStore, read, {
      keptAs: ["templates", characterId],
      enough: (kept) => !latest && kept.rules === rules,
      // The items of a campaign are not kept: who may see them can change.
      keep: ({ rules, templates }) => ({ rules, templates: templates.filter(isOfRules) }),
    }),
    select: ({ templates }: Kept) => templates,
    enabled,
    staleTime: latest ? 0 : Number.POSITIVE_INFINITY,
  });
}

const isOfRules = ({ source }: Template): boolean => source?.kind !== "campaign";
