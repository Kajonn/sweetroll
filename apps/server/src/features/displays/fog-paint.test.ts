import type { FogStroke } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { covers, type Dab } from "../scenes/fog.ts";
import { paintFog } from "./fog-paint.ts";

/** White pixels, and which of them stay white. */
async function painted(width: number, height: number, fog: readonly FogStroke[], channels = 3) {
  const data = Buffer.alloc(width * height * channels, 255);
  await paintFog({ data, width, height, channels }, fog);
  return Array.from({ length: width * height }, (_, pixel) => {
    const values = [...data.subarray(pixel * channels, (pixel + 1) * channels)];
    const color = values.slice(0, 3).join();
    if (channels === 4 && values[3] !== 255) return "clear";
    return color === "255,255,255" ? "open" : color === "0,0,0" ? "black" : color;
  });
}

/** What the fog says of every pixel, asked one by one. */
const expected = (width: number, height: number, fog: readonly FogStroke[]) =>
  Array.from({ length: width * height }, (_, pixel) => {
    const middle = { x: ((pixel % width) + 0.5) / width, y: (Math.floor(pixel / width) + 0.5) / height };
    const last = fog.findLast(({ runs }) => runs.some((dab) => covers(dab, middle)));
    return last?.mode === "reveal" ? "open" : "black";
  });

let seed = 11;
const random = () => {
  seed = (seed * 16_807) % 2_147_483_647;
  return seed / 2_147_483_647;
};
const dab = (largest: number): Dab => ({ x: random(), y: random(), r: random() * largest });

describe("painting the fog", () => {
  it("starts black", async () => {
    expect(new Set(await painted(7, 5, []))).toEqual(new Set(["black"]));
  });

  it.each([
    { width: 97, height: 41, largest: 0.3 },
    // More rows than are painted at a time.
    { width: 33, height: 150, largest: 0.1 },
    { width: 1, height: 60, largest: 0.6 },
    { width: 60, height: 1, largest: 0.6 },
  ])("agrees with the strokes in every pixel of $width × $height", async ({ width, height, largest }) => {
    for (let round = 0; round < 8; round += 1) {
      const fog = Array.from({ length: 1 + round * 3 }, (_, index) => ({
        mode: index % 3 === 1 ? ("conceal" as const) : ("reveal" as const),
        runs: Array.from({ length: 5 }, () => dab(largest)),
      }));
      const pixels = await painted(width, height, fog);
      expect(pixels).toEqual(expected(width, height, fog));
    }
  });

  it("takes the smallest and the largest dabs", async () => {
    const fog: FogStroke[] = [
      { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 1e300 }] },
      { mode: "conceal", runs: [{ x: 0.5, y: 0.5, r: 1e-300 }] },
    ];
    const pixels = await painted(9, 9, fog);
    expect(pixels.map((color, pixel) => (color === "black" ? pixel : -1)).filter((p) => p >= 0)).toEqual([
      40,
    ]);
  });

  it("hides what is transparent too", async () => {
    const fog: FogStroke[] = [{ mode: "reveal", runs: [{ x: 0, y: 0, r: 0.6 }] }];
    expect(await painted(12, 12, fog, 4)).toEqual(expected(12, 12, fog));
  });
});
