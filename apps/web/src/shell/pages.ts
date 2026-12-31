import { type ComponentType, createElement, lazy, type ReactNode, useEffect, useMemo, useState } from "react";
import { deviceSetting } from "../session/device.ts";
import { useOnline } from "../sync/online.ts";

const lastReload = deviceSetting("sweetroll.reloaded");
const AGAIN_AFTER_MS = 60_000;

export type Page<Props extends object = object> = {
  /** Loads the screen before it is opened. */
  load(): Promise<unknown>;
  /** The screen, once it is there. */
  loaded(): ComponentType<Props> | undefined;
  Lazy: ComponentType<Props>;
};

/** A screen, or a part of one, that loads when it is first opened. */
export function page<Props extends object = object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
): Page<Props> {
  let loaded: ComponentType<Props> | undefined;
  let loading: Promise<{ default: ComponentType<Props> }> | undefined;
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
  const Lazy = lazy(() => get().catch(startAgain)) as unknown as ComponentType<Props>;
  return { load: get, loaded: () => loaded, Lazy };
}

/**
 * React holds a screen back for a moment after it showed that it loads, so
 * what is there already is drawn directly.
 */
export function Show({ page }: { page: Page }) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: what is loaded later does not change this screen.
  const Screen = useMemo(() => page.loaded() ?? page.Lazy, [page]);
  return createElement(Screen);
}

/**
 * A part that loads after the screen around it, such as what opens on a tap.
 * The screen works without it, also when it cannot be loaded for now.
 */
export function Part<Props extends object>({
  page,
  meanwhile = null,
  ...props
}: { page: Page<Props>; meanwhile?: ReactNode } & Props): ReactNode {
  const online = useOnline();
  const [, drawAgain] = useState(0);
  const Loaded = page.loaded();
  useEffect(() => {
    // Some browsers do not ask again for a file that they failed to get once.
    if (Loaded || !(online || hasFiles())) return;
    let wanted = true;
    page
      .load()
      .catch(startAgain)
      .then(() => wanted && drawAgain((count) => count + 1))
      .catch(() => {});
    return () => {
      wanted = false;
    };
  }, [page, Loaded, online]);
  return Loaded ? createElement(Loaded, props as unknown as Props) : meanwhile;
}

/** The app was here before, so its files are on this device. */
const hasFiles = () => Boolean(navigator.serviceWorker?.controller);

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
