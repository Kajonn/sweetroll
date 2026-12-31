import type { ReactNode } from "react";
import { deviceSetting } from "./device.ts";
import { useDeviceSetting } from "./SessionContext.ts";

/** Shows technical IDs and revisions. It changes what is drawn, never what is allowed. */
export const debugSetting = deviceSetting("sweetroll.debug");

export const useDebug = (): boolean => useDeviceSetting(debugSetting) === "on";

export function DebugOnly({ children }: { children: ReactNode }) {
  return useDebug() ? children : null;
}
