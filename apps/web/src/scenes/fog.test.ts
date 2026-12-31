import { describe, expect, it } from "vitest";
import { type Dab, type FogStroke, isRevealed, placeOn, strokeTo, WHOLE_MAP, withStroke } from "./fog.ts";

const dab = (x: number, y: number, r = 0.1): Dab => ({ x, y, r });
const reveal = (...runs: Dab[]): FogStroke => ({ mode: "reveal", runs });
const conceal = (...runs: Dab[]): FogStroke => ({ mode: "conceal", runs });

describe("the fog", () => {
  it("covers everything until the last stroke over a point reveals it", () => {
    const at = { x: 0.5, y: 0.5 };
    expect(isRevealed([], at)).toBe(false);
    expect(isRevealed([reveal(dab(0.5, 0.55))], at)).toBe(true);
    expect(isRevealed([reveal(dab(0.5, 0.5)), conceal(dab(0.5, 0.5, 0.01))], at)).toBe(false);
    expect(isRevealed([reveal(dab(0.5, 0.5)), conceal(dab(0.9, 0.9))], at)).toBe(true);
  });

  it("forgets what is under a stroke over the whole map", () => {
    const fog = [reveal(dab(0.2, 0.2)), conceal(dab(0.3, 0.3))];
    expect(withStroke(fog, reveal(dab(0.4, 0.4)))).toHaveLength(3);
    expect(withStroke(fog, conceal(WHOLE_MAP))).toEqual([conceal(WHOLE_MAP)]);
  });
});

describe("a stroke of the brush", () => {
  it("has no gaps, however fast the hand is", () => {
    const dabs = strokeTo([dab(0.1, 0.1)], { x: 0.5, y: 0.1 }, 512);
    expect(dabs.map(({ x }) => x)).toEqual([0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5]);
    expect(dabs.every(({ y, r }) => y === 0.1 && r === 0.1)).toBe(true);
  });

  it("adds nothing for a hand that rests, and ends where no more fits", () => {
    const start = [dab(0.1, 0.1)];
    expect(strokeTo(start, { x: 0.12, y: 0.1 }, 512)).toBe(start);
    expect(strokeTo(start, { x: 1, y: 1 }, 4)).toHaveLength(4);
    expect(strokeTo(start, { x: 1, y: 1 }, 1)).toBe(start);
  });

  it("stays on the map", () => {
    expect(placeOn({ x: -0.2, y: 1.7 })).toEqual({ x: 0, y: 1 });
    expect(placeOn({ x: 0.123456, y: 0.5 })).toEqual({ x: 0.1235, y: 0.5 });
  });
});
