import { useQuery } from "@tanstack/react-query";
import type { CallOutput } from "../../api/call.ts";
import { useCall } from "../../api/client.ts";
import { storedRead } from "../../sync/stored-read.ts";
import { useStore } from "../../sync/SyncContext.ts";
import { type Sheet, useSheet } from "../sheet/SheetContext.ts";

// The texts of the rules, such as spells and conditions, in tables. A
// published version never changes, so what the device keeps stays right until
// the character has other rules.

export type Table = CallOutput<"GET /characters/{characterId}/reference-data/{datasetId}">["dataset"];

type Kept<Value> = { readonly rules: string; readonly value: Value };

const rulesOf = ({ systemVersionId, extensions }: Sheet["play"]["character"]): string =>
  [systemVersionId, ...extensions.map(({ versionId }) => versionId)].join(" ");

function useRead<Value>(name: string, read: (signal: AbortSignal) => Promise<Value>, enabled = true) {
  const openStore = useStore();
  const { characterId, play } = useSheet();
  const rules = rulesOf(play.character);
  return useQuery({
    queryKey: ["rules-texts", characterId, name, rules],
    queryFn: storedRead(
      openStore,
      async (signal): Promise<Kept<Value>> => ({ rules, value: await read(signal) }),
      { keptAs: ["rules-texts", characterId, name], enough: (kept) => kept.rules === rules },
    ),
    select: ({ value }: Kept<Value>) => value,
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Which tables there are. */
export function useTables() {
  const call = useCall();
  const { characterId } = useSheet();
  return useRead("tables", async (signal) => {
    const input = { params: { characterId } };
    return (await call("GET /characters/{characterId}/reference-data", input, { signal })).datasets;
  });
}

export function useTable(datasetId: string | undefined) {
  const call = useCall();
  const { characterId } = useSheet();
  return useRead(
    `table ${datasetId}`,
    async (signal) => {
      const input = { params: { characterId, datasetId: datasetId ?? "" } };
      const answer = await call("GET /characters/{characterId}/reference-data/{datasetId}", input, {
        signal,
      });
      return answer.dataset;
    },
    datasetId !== undefined,
  );
}
