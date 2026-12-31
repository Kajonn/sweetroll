import { useEffect } from "react";
import { THROWN } from "../../dice/offer.ts";
import { Part, page } from "../../shell/pages.ts";
import type { Result } from "./result.ts";

const CARD = page(() => import("./LatestResult.tsx"));

/** The card of the last result. It loads right after the sheet, before anything was rolled. */
export function LastResult({ result, onClose }: { result: Result | undefined; onClose: () => void }) {
  useEffect(() => {
    // Without it now, the first result asks again.
    CARD.load().catch(() => {});
  }, []);
  // While dice fall, the result of the roll before would pass for theirs.
  useEffect(() => {
    addEventListener(THROWN, onClose);
    return () => removeEventListener(THROWN, onClose);
  }, [onClose]);
  return result && <Part page={CARD} result={result} onClose={onClose} />;
}
