import { type QueryClient, type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { updates } from "../offline/updates.ts";

type Kept<Value> = { readonly value: Value; readonly release: () => void };

/**
 * What someone wrote and did not save yet. When they come back to the screen
 * it is still there, for as long as the app is open. It is not kept on the
 * device, and closing the app asks first.
 */
export function useUnsaved<Value>(of: QueryKey) {
  const client = useQueryClient();
  const [key] = useState<QueryKey>(() => ["unsaved", ...of]);
  const [value, setValue] = useState(() => client.getQueryData<Kept<Value>>(key)?.value);
  const set = useCallback(
    (next: Value | undefined) => {
      const kept = client.getQueryData<Kept<Value>>(key);
      if (next === undefined) {
        kept?.release();
        client.removeQueries({ queryKey: key });
      } else {
        client.setQueryDefaults(key, { gcTime: Number.POSITIVE_INFINITY });
        client.setQueryData<Kept<Value>>(key, { value: next, release: kept?.release ?? guard(client, key) });
      }
      setValue(next);
    },
    [client, key],
  );
  return [value, set] as const;
}

/** Lets nothing close the app without a question while something is unsaved. */
function guard(client: QueryClient, key: QueryKey): () => void {
  const isUnsaved = () => client.getQueryData(key) !== undefined;
  const release = updates.hold(isUnsaved);
  const warn = (event: BeforeUnloadEvent) => {
    if (isUnsaved()) event.preventDefault();
  };
  window.addEventListener("beforeunload", warn);
  return () => {
    release();
    window.removeEventListener("beforeunload", warn);
  };
}
