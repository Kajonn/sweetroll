// Fails when a source file grows past its line budget. Small files keep
// changes reviewable and keep each unit's purpose clear.
//
// Files ported from the old app that are still over budget are listed in
// budget-exceptions.json with their current size. They may shrink but not
// grow; once one is within budget, its entry must be removed.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP = new Set(["node_modules", "dist", "coverage"]);
const SOURCE_LIMIT = 500;
const TEST_LIMIT = 1000;

const exceptions: Record<string, number> = JSON.parse(
  readFileSync(new URL("budget-exceptions.json", import.meta.url), "utf8"),
);

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts") && !name.includes(".generated.")) yield path;
  }
}

const problems: string[] = [];
const seen = new Set<string>();
for (const dir of ["packages", "apps", "tools"]) {
  for (const path of files(join(ROOT, dir))) {
    const file = relative(ROOT, path);
    const lines = readFileSync(path, "utf8").split("\n").length;
    const limit = /\.test\.tsx?$/.test(file) ? TEST_LIMIT : SOURCE_LIMIT;
    const ceiling = exceptions[file];
    if (ceiling !== undefined) {
      seen.add(file);
      if (lines <= limit) problems.push(`${file}: within budget now; remove it from budget-exceptions.json`);
      else if (lines > ceiling) problems.push(`${file}: ${lines} lines, grew past its recorded ${ceiling}`);
    } else if (lines > limit) {
      problems.push(`${file}: ${lines} lines (budget ${limit})`);
    }
  }
}
for (const file of Object.keys(exceptions)) {
  if (!seen.has(file)) problems.push(`${file}: listed in budget-exceptions.json but not found`);
}

if (problems.length > 0) {
  console.error(`Line budget problems:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
const pending = Object.keys(exceptions).length;
console.log(`All files are within their line budgets (${pending} ported files still to split).`);
