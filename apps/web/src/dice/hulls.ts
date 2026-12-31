import { SHAPES } from "./shapes.ts";
import type { Hulls } from "./simulation.ts";

/** Reads hulls.bin, which tools/bake-dice.ts writes: how many numbers each die has, and then the numbers. */
export function readHulls(file: ArrayBuffer): Hulls {
  const lengths = new Uint32Array(file, 0, SHAPES.length);
  let at = lengths.byteLength;
  return new Map(
    SHAPES.map((sides, place) => {
      const corners = new Float32Array(file, at, lengths[place]);
      at += corners.byteLength;
      return [sides, corners];
    }),
  );
}
