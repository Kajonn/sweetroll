import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { anchors, brokenLinks, designFile, headings, ledgerProblems, SPEC, slug } from "./ledger.ts";

describe("spec ledger", () => {
  const design = designFile();

  it.skipIf(design === undefined)("lists every design heading and nothing else", () => {
    const readme = readFileSync(join(SPEC, "README.md"), "utf8");
    expect(ledgerProblems(readFileSync(design ?? "", "utf8"), readme)).toEqual([]);
  });

  it("has no broken links", () => {
    expect(brokenLinks()).toEqual([]);
  });

  it("reads headings and anchors the way GitHub does", () => {
    const markdown =
      "# A. Title\n```\n# not a heading\n```\n## 4.1 Shared, interaction (v2)\n## Notes\n## Notes\n";
    expect(headings(markdown)).toEqual(["A. Title", "4.1 Shared, interaction (v2)", "Notes", "Notes"]);
    expect(headings(markdown, 1)).toEqual(["A. Title"]);
    expect(slug("6.7 Pinned rules `x` and non-breaking (owner)")).toBe(
      "67-pinned-rules-x-and-non-breaking-owner",
    );
    expect([...anchors(markdown)]).toEqual(["a-title", "41-shared-interaction-v2", "notes", "notes-1"]);
  });

  it("reports missing and unknown ledger rows", () => {
    const readme =
      "# Spec\n\n## Ledger\n\n| Design section | Where |\n|---|---|\n| 1. One | x |\n| 9. Gone | y |\n";
    expect(ledgerProblems("# 1. One\n## 1.1 Two\n### 1.1.1 Deep\n", readme)).toEqual([
      "missing from the ledger: 1.1 Two",
      "not a design heading: 9. Gone",
    ]);
  });
});
