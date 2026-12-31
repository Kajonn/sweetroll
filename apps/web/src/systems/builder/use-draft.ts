import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { updates } from "../../offline/updates.ts";
import { useWake } from "../../sync/SyncContext.ts";
import { Draft, type DraftState } from "../draft/draft.ts";

type Known<Document> = { revision: number; document: Document };

/** Drafts that someone went away from before the server had everything. */
const leftKey = (id: string) => ["unsaved-draft", id];

/**
 * The working copy of a draft, from what the server has. It is one copy for
 * as long as the builder is open, and is found again by who comes back before
 * all of it is saved.
 */
export function useDraft<Document extends object>(
  id: string,
  /** What the server has, once it is certain to be new. */
  known: Known<Document> | undefined,
  save: ConstructorParameters<typeof Draft<Document>>[1],
): [DraftState<Document>, Draft<Document>] | undefined {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => client.getQueryData<Draft<Document>>(leftKey(id)));
  if (draft === undefined && known !== undefined) setDraft(new Draft(known, save));

  // Changed somewhere else, with nothing here that would be lost by it.
  useEffect(() => {
    if (draft === undefined || known === undefined) return;
    const { status, revision } = draft.get();
    if (status === "saved" && known.revision > revision) draft.takeTheirs(known);
  }, [draft, known]);

  useWake(useCallback(() => draft?.retry(), [draft]));
  useEffect(() => {
    if (draft === undefined) return;
    client.removeQueries({ queryKey: leftKey(id) });
    const isUnsaved = () => draft.get().status !== "saved";
    const release = updates.hold(isUnsaved);
    const warn = (event: BeforeUnloadEvent) => {
      if (isUnsaved()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      const stop = () => {
        release();
        window.removeEventListener("beforeunload", warn);
      };
      if (!isUnsaved()) return stop();
      client.setQueryDefaults(leftKey(id), { gcTime: Number.POSITIVE_INFINITY });
      client.setQueryData(leftKey(id), draft);
      const unsubscribe = draft.subscribe(() => {
        if (isUnsaved()) return;
        if (client.getQueryData(leftKey(id)) === draft) client.removeQueries({ queryKey: leftKey(id) });
        unsubscribe();
        stop();
      });
      void draft.flush();
    };
  }, [client, draft, id]);

  const state = useSyncExternalStore(draft?.subscribe ?? never, () => draft?.get());
  return draft && state ? [state, draft] : undefined;
}

const never = () => () => {};
