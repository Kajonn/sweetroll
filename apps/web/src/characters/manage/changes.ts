import { UPLOAD_MS } from "../../api/change.ts";
import { LIBRARY } from "../library.ts";
import { useSheet } from "../sheet/SheetContext.ts";

/** For `useChange`: the button of a change to this character stays busy until the sheet shows it. */
export function useShown({ upload = false }: { upload?: boolean } = {}) {
  const { refresh } = useSheet();
  return { touches: [LIBRARY], after: refresh, ...(upload && { timeoutMs: UPLOAD_MS }) };
}
