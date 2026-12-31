import { describe, expect, it } from "vitest";
import { PLAY } from "../../testing/sheet.tsx";
import { factsOf, resourcesOf, resourceText, rollsOf } from "./summary.ts";

const doubled = { ...PLAY.view, sheets: [...PLAY.view.sheets, ...PLAY.view.sheets] };

describe("a character in one row", () => {
  it("has each resource once, however often the sheet shows it", () => {
    expect(resourcesOf(doubled).map(({ label }) => label)).toEqual(["Health"]);
    expect(resourceText(doubled)).toBe("Health 3/12");
  });

  it("has what it does by itself before what its items let it do", () => {
    const labels = rollsOf(doubled).map(({ label }) => label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels.slice(-2)).toEqual(["Strike", "Damage with both hands"]);
  });

  it("has the numbers that the rules work out", () => {
    expect(factsOf(PLAY.view)).toEqual(["Guard 14"]);
  });
});
