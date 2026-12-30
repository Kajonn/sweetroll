import { decodeSystemDocument, decodeSystemExport } from "@sweetroll/rules/package";
import { describe, expect, it } from "vitest";

import { compileDocument } from "../../packages/rules/src/language/compile-document.ts";
import { differences, normalize, unexpected, unintended } from "./publish.ts";
import { type PublishCase, publishCases } from "./publish-cases.ts";
import { currentAppPresent } from "./sources.ts";

describe("publish parity", () => {
  it("ignores identifiers, times and checksums, but not whether they are there", () => {
    const version = (systemId: string, checksum: string) => ({
      systemId,
      createdAt: "2026-12-30T08:00:00Z",
      package: { name: "Ember Trail", integrity: { checksum } },
    });
    expect(normalize(version("a", "1"))).toEqual(normalize(version("b", "2")));
    const { createdAt: _createdAt, ...undated } = version("a", "1");
    expect(differences(normalize(version("a", "1")), normalize(undated))).toEqual([
      '/createdAt: "<time>" ≠ nothing',
    ]);
  });

  it("names every place that differs, and disregards key order", () => {
    expect(differences({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 })).toEqual([]);
    expect(differences({ a: 1, b: [1, 2] }, { a: "1", b: [1, 3, 4] })).toEqual([
      '/a: 1 ≠ "1"',
      "/b/1: 2 ≠ 3",
      "/b/2: nothing ≠ 4",
    ]);
    expect(differences([], {})).toEqual(["/: [] ≠ {}"]);
  });

  it("allows a refusal that names the place, and nothing else", () => {
    const refused = (path: string) => ({ published: { diagnostics: [{ path }] } });
    const compare = (left: string, right: string) => unintended(differences(refused(left), refused(right)));
    expect(compare("", "/expressions/0/source")).toEqual([]);
    expect(compare("/expressions/0/source", "")).toHaveLength(1);
    expect(compare("/expressions/0/source", "/expressions/1/source")).toHaveLength(1);
  });

  it("allows more wrong formulas after the first, and nothing else", () => {
    const finding = (path: string) => ({ code: "missing_reference", path, message: "", severity: "error" });
    const draft = (...paths: string[]) => ({ opened: { assessment: { diagnostics: paths.map(finding) } } });
    const compare = (left: string[], right: string[]) =>
      unintended(differences(draft(...left), draft(...right)));
    const [first, second] = ["/expressions/0/source", "/expressions/1/source"];
    expect(compare([first], [first, second])).toEqual([]);
    expect(compare([first, second], [first])).toHaveLength(1);
    expect(compare([], [first])).toHaveLength(1);
    expect(compare([first], [first, "/sheets/0"])).toHaveLength(1);
  });

  it("reports a reference that does not do what the fixture is there for", () => {
    expect(unexpected("refused", { opened: { status: 422 } })).toEqual([]);
    expect(unexpected("refused", { opened: { status: 200 } })).toEqual([
      "reference /opened/status: 422 ≠ 200",
    ]);
    expect(unexpected("publishes", {})).toHaveLength(4);
  });

  it.skipIf(!currentAppPresent())("holds valid fixtures and one of every mistake it names", async () => {
    for (const fixture of await publishCases()) {
      expect(isValid(fixture), fixture.name).toBe(fixture.expect === "publishes");
    }
  });
});

function isValid(fixture: PublishCase): boolean {
  if ("exported" in fixture) return decodeSystemExport(JSON.stringify(fixture.exported)).ok;
  const decoded = decodeSystemDocument(fixture.document);
  const id = "00000000-0000-4000-8000-000000000000";
  return (
    decoded.ok && compileDocument(decoded.value, { systemId: id, versionId: id, semanticVersion: "0.0.0" }).ok
  );
}
