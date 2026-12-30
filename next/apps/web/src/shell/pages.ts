import { type ComponentType, createElement, lazy, useState } from "react";
import { deviceSetting } from "../session/device.ts";

const lastReload = deviceSetting("sweetroll.reloaded");
const AGAIN_AFTER_MS = 60_000;

export type Page = {
  /** Loads the screen before it is opened. */
  load(): Promise<unknown>;
  /** The screen, once it is there. */
  loaded(): ComponentType | undefined;
  Lazy: ComponentType;
};

/** A screen that loads when it is first opened. */
export function page(load: () => Promise<{ default: ComponentType }>): Page {
  let loaded: ComponentType | undefined;
  let loading: Promise<{ default: ComponentType }> | undefined;
  const get = () => {
    loading ??= load().then(
      (module) => {
        loaded = module.default;
        return module;
      },
      (error) => {
        loading = undefined;
        throw error;
      },
    );
    return loading;
  };
  return { load: get, loaded: () => loaded, Lazy: lazy(() => get().catch(startAgain)) };
}

/**
 * React holds a screen back for a moment after it showed that it loads, so
 * what is there already is drawn directly.
 */
export function Show({ page }: { page: Page }) {
  const [Screen] = useState(() => page.loaded() ?? page.Lazy);
  return createElement(Screen);
}

/**
 * After a new version was put on the server its files have other names, so a
 * page from before starts again, once.
 */
function startAgain(error: unknown): Promise<never> {
  const recently = Date.now() - Number(lastReload.read() ?? 0) < AGAIN_AFTER_MS;
  if (recently || !navigator.onLine) throw error;
  lastReload.write(String(Date.now()));
  location.reload();
  return new Promise(() => {});
}
