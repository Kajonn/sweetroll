import { type Page, page } from "./pages.ts";
import { lastPath, startPath } from "./places.ts";

/** The screens by their address. Each loads when it is first opened. */
export const SCREENS: readonly { path: string; page: Page }[] = [
  { path: "/account", page: page(() => import("../account/Account.tsx")) },
  { path: "/characters", page: page(() => import("../characters/Library.tsx")) },
  { path: "/characters/new", page: page(() => import("../characters/Create.tsx")) },
  { path: "/characters/activity", page: page(() => import("../characters/Activity.tsx")) },
  { path: "/characters/:characterId/:view?", page: page(() => import("../characters/Character.tsx")) },
  { path: "/campaigns", page: page(() => import("../campaigns/Library.tsx")) },
  { path: "/campaigns/new", page: page(() => import("../campaigns/New.tsx")) },
  { path: "/campaigns/join", page: page(() => import("../campaigns/Join.tsx")) },
  { path: "/campaigns/:campaignId/:view?/:item?", page: page(() => import("../campaigns/Campaign.tsx")) },
  { path: "/systems", page: page(() => import("../systems/Library.tsx")) },
  { path: "/systems/new", page: page(() => import("../systems/New.tsx")) },
  { path: "/systems/:systemId/versions", page: page(() => import("../systems/Versions.tsx")) },
  { path: "/systems/:systemId/extensions", page: page(() => import("../systems/Extensions.tsx")) },
  {
    path: "/systems/:systemId/extensions/:extensionId/versions",
    page: page(() => import("../systems/ExtensionVersions.tsx")),
  },
  {
    path: "/systems/:systemId/extensions/:extensionId/:area?/:item?/:part?",
    page: page(() => import("../systems/builder/ExtensionBuilder.tsx")),
  },
  {
    path: "/systems/:systemId/:area?/:item?/:part?",
    page: page(() => import("../systems/builder/Builder.tsx")),
  },
];

const PATIENCE_MS = 500;

/** Loads the screen of an address, but does not keep anyone waiting for long. */
export async function loadScreen(path: string): Promise<void> {
  const [address = ""] = (path === "/" ? startPath(lastPath.read()) : path).split("?");
  const found = SCREENS.find((screen) => {
    const pattern = screen.path.replaceAll(/\/:\w+\?/g, "(/[^/]+)?").replaceAll(/:\w+/g, "[^/]+");
    return new RegExp(`^${pattern}/?$`).test(address);
  });
  if (found === undefined) return;
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS));
  await Promise.race([found.page.load().catch(() => {}), patience]);
}
