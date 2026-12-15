// Fails when a source file grows past its line budget. Small files keep
// changes reviewable and keep each unit's purpose clear.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP = new Set(["node_modules", "dist", "coverage", ".turbo"]);
const SOURCE_LIMIT = 500;
const TEST_LIMIT = 1000;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts") && !name.includes(".generated.")) yield path;
  }
}

const overBudget: string[] = [];
for (const dir of ["packages", "apps", "tools"]) {
  for (const path of files(join(ROOT, dir))) {
    const lines = readFileSync(path, "utf8").split("\n").length;
    const isTest = /\.test\.tsx?$/.test(path);
    const limit = isTest ? TEST_LIMIT : SOURCE_LIMIT;
    if (lines > limit) overBudget.push(`${relative(ROOT, path)}: ${lines} lines (budget ${limit})`);
  }
}

if (overBudget.length > 0) {
  console.error(`Files over their line budget:\n  ${overBudget.join("\n  ")}`);
  process.exit(1);
}
console.log("All files are within their line budgets.");
