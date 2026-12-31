import { describe, expect, it } from "vitest";
import { coverAll, covers, revealedAfter } from "./fog.ts";

const middle = { x: 0.5, y: 0.5 };
const stroke = (mode: "reveal" | "conceal", ...runs: { x: number; y: number; r: number }[]) => ({
  mode,
  runs,
});

describe("fog", () => {
  it("covers what lies within the radius, the edge included", () => {
    const dab = { x: 0.5, y: 0.5, r: 0.25 };
    expect(covers(dab, { x: 0.75, y: 0.5 })).toBe(true);
    expect(covers(dab, { x: 0.7, y: 0.7 })).toBe(false);
  });

  it("finds a dab that reaches every corner", () => {
    const whole = { ...middle, r: 0.71 };
    expect(coverAll(stroke("reveal", { ...middle, r: 0.7 }))).toBeUndefined();
    expect(coverAll(stroke("reveal", { x: 0, y: 0, r: 1.4 }))).toBeUndefined();
    expect(coverAll(stroke("reveal", { x: 0, y: 0, r: 0.1 }, whole))).toBe(whole);
    expect(coverAll(stroke("conceal", { ...middle, r: 1e300 }))).toEqual({ ...middle, r: 1e300 });
  });

  it("changes only what a stroke covers", () => {
    const near = { x: 0.4, y: 0.4, r: 0.2 };
    const far = { x: 0.9, y: 0.9, r: 0.05 };
    expect(revealedAfter(stroke("reveal", far, near), middle, false)).toBe(true);
    expect(revealedAfter(stroke("conceal", near), middle, true)).toBe(false);
    for (const before of [true, false]) {
      expect(revealedAfter(stroke("reveal", far), middle, before)).toBe(before);
      expect(revealedAfter(stroke("conceal", far), middle, before)).toBe(before);
    }
  });
});
