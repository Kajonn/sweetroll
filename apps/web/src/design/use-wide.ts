import { useCallback, useSyncExternalStore } from "react";

/** Where Columns stand side by side; see Frame.module.css. */
const WIDE = 900;

/** Whether there is a side column, for what a phone shows elsewhere or not at all. */
export function useWide(from = WIDE): boolean {
  const width = `(min-width: ${from}px)`;
  const subscribe = useCallback(
    (listener: () => void) => {
      const query = matchMedia(width);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    [width],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(width).matches);
}
