import type { Change } from "@sweetroll/contracts";
import { useCallback, useEffect, useRef } from "react";
import { useCall } from "../api/client.ts";
import { useAccount } from "../session/SessionContext.ts";
import type { Watching } from "./watching.ts";

/**
 * Lets the dice that others at the table throw fall on this screen too. Tells
 * of a roll when its dice lie, or at once when none are shown.
 */
export function useWatching(
  campaignId: string,
  listen: (onChange: (change: Change) => void) => () => void,
): (rollId: string) => Promise<void> {
  const call = useCall();
  const { simulatedDice, preferences } = useAccount();
  const watches = simulatedDice && preferences.show3dDice;
  const watching = useRef<Watching>(undefined);
  useEffect(() => {
    if (!watches) return;
    let wanted = true;
    import("./watching.ts")
      .then(({ watchThrows }) => {
        if (wanted) watching.current = watchThrows({ call, campaignId, listen });
      })
      .catch(() => {});
    return () => {
      wanted = false;
      watching.current?.stop();
      watching.current = undefined;
    };
  }, [watches, call, campaignId, listen]);
  return useCallback(async (rollId) => watching.current?.landed(rollId), []);
}
