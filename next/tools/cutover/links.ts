/**
 * After the files have moved: links in the documents that still name the place
 * where a file was. A link to a file that is gone goes to the tag legacy-final.
 *
 *   node links.ts <file with the paths before the move>
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

const HISTORY = "https://github.com/Kajonn/sweetroll/blob/legacy-final/";
const MOVES: readonly (readonly [from: string, to: string])[] = [
  ["tests/integration/scenarios/", "scenarios/"],
  ["tests/integration/fixtures/", "scenarios/fixtures/"],
  ["design_v2.md", "docs/archive/design_v2.md"],
  ["next/", ""],
];

/** Where a path of before the move is now. */
const now = (path: string): string => {
  const [from, to] = MOVES.find(([from]) => path.startsWith(from)) ?? ["", ""];
  return to + path.slice(from.length);
};

const before = readFileSync(process.argv[2] ?? "", "utf8")
  .split("\n")
  .filter(Boolean);
const wasAt = new Map(before.map((path) => [now(path), path]));
const isThere = (path: string) => existsSync(path) && (statSync(path).isDirectory() || wasAt.has(path));

for (const file of execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean)) {
  const old = wasAt.get(file);
  if (old === undefined) throw new Error(`${file} was nowhere before.`);
  const text = readFileSync(file, "utf8");
  const changed = text.replace(/\]\(([^)\s#]+)(#[^)\s]*)?\)/g, (link, to: string, anchor = "") => {
    if (/^[a-z]+:/.test(to)) return link;
    const target = normalize(join(dirname(old), to));
    const place = now(target);
    if (!isThere(place)) return `](${HISTORY}${target}${anchor})`;
    const path = relative(dirname(file), place);
    return `](${path}${to.endsWith("/") ? "/" : ""}${anchor})`;
  });
  if (changed !== text) writeFileSync(file, changed);
}
