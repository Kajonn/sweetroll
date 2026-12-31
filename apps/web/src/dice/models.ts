import type { PhysicalDieSides } from "@sweetroll/rules/dice";
import modelFile from "./models.bin?url";
import { SHAPES } from "./shapes.ts";

export type Model = {
  /** Three numbers and nothing for each corner, in steps of 1/STEPS. */
  readonly corners: Int16Array<ArrayBuffer>;
  /** Three corners for each triangle, first those of the body and then those of its numbers. */
  readonly triangles: Uint16Array<ArrayBuffer>;
  /** How many of the triangles are the body. */
  readonly body: number;
};
export type Models = ReadonlyMap<PhysicalDieSides, Model>;

/** Reads models.bin, which tools/bake-dice.ts writes: how much each die has, and then the dice. */
export function readModels(file: ArrayBuffer): Models {
  const counts = new Uint32Array(file, 0, SHAPES.length * 3);
  let at = counts.byteLength;
  const take = (length: number) => {
    const part = new Int16Array(file, at, length);
    at += part.byteLength;
    return part;
  };
  return new Map(
    SHAPES.map((sides, place) => {
      const [size = 0, body = 0, ink = 0] = counts.subarray(place * 3);
      const corners = new Int16Array(size * 4);
      for (const axis of [0, 1, 2]) {
        let now = 0;
        for (const [corner, step] of take(size).entries()) {
          now += step;
          corners[corner * 4 + axis] = now;
        }
      }
      const triangles = new Uint16Array((body + ink) * 3);
      let newest = 0;
      for (const [corner, back] of take(triangles.length).entries()) {
        // As differences they can be larger than half of what fits.
        triangles[corner] = newest - (back & 0xffff);
        if (back === 0) newest += 1;
      }
      return [sides, { corners, triangles, body }];
    }),
  );
}

export async function loadModels(): Promise<Models> {
  const answer = await fetch(modelFile);
  if (!answer.ok) throw new Error(`The dice did not load: ${answer.status}`);
  return readModels(await answer.arrayBuffer());
}
