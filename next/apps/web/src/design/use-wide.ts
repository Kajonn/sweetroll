import { useSyncExternalStore } from "react";

/** Where Columns stand side by side; see Frame.module.css. */
const WIDE = "(min-width: 900px)";

/** Whether there is a side column, for what a phone shows elsewhere or not at all. */
export const useWide = (): boolean => useSyncExternalStore(subscribe, () => matchMedia(WIDE).matches);

function subscribe(listener: () => void): () => void {
  const query = matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
