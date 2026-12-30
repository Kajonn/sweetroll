import { type ComponentType, lazy } from "react";
import { deviceSetting } from "../session/device.ts";

const lastReload = deviceSetting("sweetroll.reloaded");
const AGAIN_AFTER_MS = 60_000;

/**
 * A screen that loads when it is first opened. After a new version was put
 * on the server its files have other names, so a page from before starts
 * again, once.
 */
export const page = (load: () => Promise<{ default: ComponentType }>) =>
  lazy(async () => {
    try {
      return await load();
    } catch (error) {
      const recently = Date.now() - Number(lastReload.read() ?? 0) < AGAIN_AFTER_MS;
      if (recently || !navigator.onLine) throw error;
      lastReload.write(String(Date.now()));
      location.reload();
      return new Promise(() => {});
    }
  });
