import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// What the browser has to load before a route can be drawn, measured in the
// built app. A route that grows past its budget fails the check.

type Chunk = {
  file: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
};
export type Manifest = Record<string, Chunk>;

/**
 * JavaScript in kB of 1000 bytes, gzip. The start of the app counts for every
 * route, and "a + b" is a screen with the one around it.
 */
export const BUDGETS: Readonly<Record<string, number>> = {
  "index.html": 96,
  "src/account/Account.tsx": 110,
  "src/characters/Character.tsx": 120,
  "src/characters/Library.tsx": 110,
  "src/characters/Create.tsx": 110,
  "src/characters/Activity.tsx": 110,
  "src/campaigns/Library.tsx": 110,
  "src/campaigns/New.tsx": 110,
  "src/campaigns/Join.tsx": 110,
  "src/campaigns/Campaign.tsx + src/campaigns/session/Session.tsx": 126,
  "src/campaigns/Campaign.tsx + src/campaigns/Player.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/Prepare.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/Activity.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/characters/Characters.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/notes/Notes.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/items/Items.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/items/ItemScreen.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/items/Proposals.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/scenes/Scenes.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/scenes/Editor.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/scenes/Displays.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/people/Members.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/people/Invitations.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/settings/Rules.tsx": 120,
  "src/campaigns/Campaign.tsx + src/campaigns/settings/Settings.tsx": 120,
  "src/display/Display.tsx": 110,
  "src/systems/Library.tsx": 110,
  "src/systems/New.tsx": 110,
  "src/systems/builder/Builder.tsx": 120,
  "src/systems/Versions.tsx": 110,
  "src/systems/Extensions.tsx": 110,
  "src/systems/ExtensionVersions.tsx": 110,
  "src/systems/builder/ExtensionBuilder.tsx": 120,
};

/** In how many scripts a screen may come. Over HTTP/1.1 many small ones take turns. */
export const FILES: Readonly<Record<string, number>> = { "src/characters/Character.tsx": 11 };

/** Every script that a chunk needs before it runs. */
export function scriptsOf(manifest: Manifest, name: string, found = new Set<string>()): Set<string> {
  const chunk = manifest[name];
  if (chunk === undefined) throw new Error(`The build has no "${name}".`);
  if (found.has(chunk.file)) return found;
  found.add(chunk.file);
  for (const needed of chunk.imports ?? []) scriptsOf(manifest, needed, found);
  return found;
}

export function measure(
  manifest: Manifest,
  budgets: Readonly<Record<string, number>>,
  size: (file: string) => number,
  most: Readonly<Record<string, number>> = FILES,
): { route: string; kB: number; budget: number; files: number; ok: boolean }[] {
  return Object.entries(budgets).map(([route, budget]) => {
    const scripts = new Set(
      ["index.html", ...route.split(" + ")].flatMap((name) => [...scriptsOf(manifest, name)]),
    );
    const kB = [...scripts].reduce((sum, file) => sum + size(file), 0) / 1000;
    const ok = kB <= budget && scripts.size <= (most[route] ?? Number.POSITIVE_INFINITY);
    return { route, kB, budget, files: scripts.size, ok };
  });
}

if (import.meta.main) {
  const dist = new URL("../dist/app/", import.meta.url);
  const manifest: Manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", dist), "utf8"));
  const size = (file: string) => gzipSync(readFileSync(new URL(file, dist)), { level: 9 }).length;
  const results = measure(manifest, BUDGETS, size);
  for (const { route, kB, budget, files, ok } of results)
    console.log(
      `${ok ? "ok  " : "OVER"} ${kB.toFixed(1).padStart(6)} of ${budget} kB in ${files} files  ${route}`,
    );
  if (results.some(({ ok }) => !ok)) process.exit(1);
}
