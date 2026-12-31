import { describe, expect, it } from "vitest";
import { fitted } from "../../pictures/prepare.ts";
import { PLAY } from "../../testing/sheet.tsx";
import { readable } from "../../composition/readable.ts";
import { linesOf } from "../../composition/Report.tsx";
import { search } from "./RulesTexts.tsx";
import { fileName } from "../../api/save-file.ts";

describe("what other rules do to a character", () => {
  const report = {
    ok: true,
    direction: "upgrade" as const,
    fromVersionId: "a",
    toVersionId: "b",
    packageFindings: [],
    blockers: [],
    addedFields: ["max_load"],
    droppedFields: ["might"],
    changedEntries: [
      {
        entryId: "e1",
        templateId: "spear",
        updatedFields: ["reach"],
        keptFields: [],
        addedFields: [],
        droppedFields: [],
        imageUpdated: false,
      },
      {
        entryId: "gone",
        templateId: "ice_axe",
        updatedFields: [],
        keptFields: [],
        addedFields: [],
        droppedFields: ["edge"],
        imageUpdated: false,
      },
    ],
    validations: [],
  };

  it("is said with the names on the sheet, and with readable ones where there are none", () => {
    expect(linesOf(report, PLAY.view)).toEqual([
      "These values go away: Might",
      "New values: Max load",
      "Ash spear of the northern river wardens: the rules have other values for Reach",
      "Ice axe: these values go away: Edge",
    ]);
  });
});

describe("looking something up in the rules", () => {
  const records = [
    { id: "a", label: "Frost", values: { says: "Cold hands. See Fire." } },
    { id: "b", label: "Fire", values: { says: "Warm hands.", heat: 3 } },
    { id: "c", label: "Fog", values: { says: null } },
  ];
  const find = (text: string) => search(records, text).map(({ label }) => label);

  it("takes all words, in any order, and names first", () => {
    expect(find("fire")).toEqual(["Fire", "Frost"]);
    expect(find("hands FROST")).toEqual(["Frost"]);
    expect(find("3")).toEqual(["Fire"]);
    expect(find("  ")).toHaveLength(3);
    expect(find("storm")).toEqual([]);
  });
});

describe("small things", () => {
  it("makes words of an ID", () => {
    expect(readable("max_load")).toBe("Max load");
  });
  it("makes a file name that every system takes", () => {
    expect(fileName("Rowan / the \u00c9lder?")).toBe("Rowan-the-\u00c9lder.json");
    expect(fileName("***")).toBe("export.json");
  });
  it("keeps the proportions of a picture and never makes it larger", () => {
    expect(fitted(8000, 4000, 2048)).toEqual({ width: 2048, height: 1024 });
    expect(fitted(100, 9000, 2048)).toEqual({ width: 23, height: 2048 });
    expect(fitted(30, 20, 2048)).toEqual({ width: 30, height: 20 });
  });
});
