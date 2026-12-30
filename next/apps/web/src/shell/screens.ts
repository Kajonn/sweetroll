import { type Page, page } from "./pages.ts";
import { lastPath, startPath } from "./places.ts";

const Later = page(() => import("./Later.tsx"));

/** The screens by their address. Each loads when it is first opened. */
export const SCREENS: readonly { path: string; page: Page }[] = [
  { path: "/account", page: page(() => import("../account/Account.tsx")) },
  { path: "/characters", page: Later },
  { path: "/campaigns", page: Later },
  { path: "/systems", page: Later },
  ...(__BENCH__
    ? [{ path: "/bench/:characterId", page: page(() => import("../../tests/bench/Bench.tsx")) }]
    : []),
];

const PATIENCE_MS = 500;

/** Loads the screen of an address, but does not keep anyone waiting for long. */
export async function loadScreen(path: string): Promise<void> {
  const [address = ""] = (path === "/" ? startPath(lastPath.read()) : path).split("?");
  const found = SCREENS.find((screen) =>
    new RegExp(`^${screen.path.replaceAll(/:\w+/g, "[^/]+")}/?$`).test(address),
  );
  if (found === undefined) return;
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS));
  await Promise.race([found.page.load().catch(() => {}), patience]);
}
