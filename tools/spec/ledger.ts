import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname;
export const SPEC = join(ROOT, "spec/");

/** The design before the rewrite, whose every heading the ledger accounts for. */
export const DESIGN = join(ROOT, "docs/archive/design_v2.md");

/** Headings of the given depths, outside fenced code blocks. */
export function headings(markdown: string, maxDepth = 6): string[] {
  const found: string[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    if (fenced) continue;
    const match = /^(#{1,6}) (.+?)\s*$/.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined && match[1].length <= maxDepth)
      found.push(match[2]);
  }
  return found;
}

/** The anchor GitHub gives a heading, without the suffix it adds to repeated headings. */
export function slug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");
}

/** Every anchor of a document, with `-1`, `-2` … for repeated headings. */
export function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const result = new Set<string>();
  for (const heading of headings(markdown)) {
    const base = slug(heading);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    result.add(count === 0 ? base : `${base}-${count}`);
  }
  return result;
}

/** The first column of the table under the `## Ledger` heading. */
export function ledgerSections(readme: string): string[] {
  const start = readme.indexOf("\n## Ledger");
  if (start < 0) return [];
  return readme
    .slice(start)
    .split("\n")
    .filter((line) => line.startsWith("| "))
    .slice(1)
    .map((line) => line.slice(2, line.indexOf(" | ")));
}

/** Design headings without a ledger row, and ledger rows that name no design heading. */
export function ledgerProblems(design: string, readme: string): string[] {
  const sections = headings(design, 2);
  const rows = ledgerSections(readme);
  return [
    ...sections
      .filter((section) => !rows.includes(section))
      .map((section) => `missing from the ledger: ${section}`),
    ...rows.filter((row) => !sections.includes(row)).map((row) => `not a design heading: ${row}`),
  ];
}

function markdownFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.name === "node_modules" || entry.name === ".git") return [];
    if (entry.isDirectory()) return markdownFiles(path);
    return entry.name.endsWith(".md") ? [path] : [];
  });
}

/**
 * Relative links in any document whose file does not exist, or whose anchor
 * names no heading of a spec file. Other anchors are not checked.
 */
export function brokenLinks(): string[] {
  const problems: string[] = [];
  const cache = new Map<string, Set<string>>();
  for (const file of markdownFiles(ROOT)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1] ?? "";
      if (/^[a-z]+:/.test(target)) continue;
      const [path = "", anchor] = target.split("#");
      const resolved = path === "" ? file : resolve(dirname(file), path);
      const where = `${relative(ROOT, file)}: ${target}`;
      if (!existsSync(resolved)) {
        problems.push(`${where} (no such file)`);
        continue;
      }
      if (anchor === undefined || !resolved.startsWith(SPEC) || !resolved.endsWith(".md")) continue;
      let known = cache.get(resolved);
      if (known === undefined) {
        known = anchors(readFileSync(resolved, "utf8"));
        cache.set(resolved, known);
      }
      if (!known.has(anchor)) problems.push(`${where} (no such heading)`);
    }
  }
  return problems;
}
