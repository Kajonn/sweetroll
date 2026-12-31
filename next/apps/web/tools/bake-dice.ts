import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tray } from "@sweetroll/rules/dice";
import { SHAPES, STEPS } from "../src/dice/shapes.ts";

// Makes the two files with the dice that the app loads from the folder with
// the dice as they were modelled: `NDice.obj`, where the material "Black" is
// the ink of the numbers, and `dN.hull.json` with the corners that the physics
// knows. src/dice/models.ts and src/dice/hulls.ts read them.
//
//   node tools/bake-dice.ts <folder>

type Triangle = [number, number, number];

function readModel(text: string) {
  const vertices: number[][] = [];
  const body: Triangle[] = [];
  const ink: Triangle[] = [];
  let triangles = body;
  for (const line of text.split("\n")) {
    const [kind, ...rest] = line.trim().split(/\s+/);
    if (kind === "v") vertices.push(rest.map(Number));
    else if (kind === "usemtl") triangles = rest[0] === "Black" ? ink : body;
    else if (kind === "f") {
      const corners = rest.map((corner) => Number(corner.split("/", 1)[0]) - 1);
      for (let at = 2; at < corners.length; at++)
        triangles.push([corners[0] as number, corners[at - 1] as number, corners[at] as number]);
    }
  }
  return { vertices, body, ink };
}

/** Numbers that follow each other are close, so their differences are small and compress well. */
const differences = (values: readonly number[]) =>
  Int16Array.from(values, (value, at) => value - (values[at - 1] ?? 0));

/** How far each corner is behind the newest one. A corner that was not used before is 0. */
function steppedBack(corners: readonly number[]): Int16Array {
  let next = 0;
  return Int16Array.from(corners, (corner) => {
    const back = next - corner;
    if (back === 0) next += 1;
    return back;
  });
}

function bakeModels(read: (name: string) => string): Buffer {
  const counts: number[] = [];
  const parts: Int16Array[] = [];
  for (const sides of SHAPES) {
    const { vertices, body, ink } = readModel(read(`${sides}Dice.obj`));
    // In the order in which the triangles use them.
    const places = new Map<number, number>();
    const corners = [...body, ...ink].flat().map((corner) => {
      const place = places.get(corner) ?? places.size;
      places.set(corner, place);
      return place;
    });
    const used = [...places.keys()].map((corner) => vertices[corner] as number[]);
    counts.push(used.length, body.length, ink.length);
    for (const axis of [0, 1, 2])
      parts.push(differences(used.map((vertex) => Math.round((vertex[axis] as number) * STEPS))));
    parts.push(steppedBack(corners));
  }
  return Buffer.concat([Buffer.from(Uint32Array.from(counts).buffer), ...parts.map(bytes)]);
}

function bakeHulls(read: (name: string) => string): Buffer {
  const hulls = SHAPES.map((sides) => {
    const corners: number[][] = JSON.parse(read(`d${sides}.hull.json`));
    // As large as they lie in the tray. Every device computes with exactly these numbers.
    return Float32Array.from(corners.flat(), (value) => value * tray.modelScale);
  });
  const lengths = Uint32Array.from(hulls, ({ length }) => length);
  return Buffer.concat([Buffer.from(lengths.buffer), ...hulls.map(bytes)]);
}

const bytes = (part: Int16Array | Float32Array) => Buffer.from(part.buffer, part.byteOffset, part.byteLength);

const folder = process.argv[2];
if (folder === undefined) throw new Error("Name the folder with the dice.");
const read = (name: string) => readFileSync(join(folder, name), "utf8");
const target = (name: string) => new URL(`../src/dice/${name}`, import.meta.url);
writeFileSync(target("models.bin"), bakeModels(read));
writeFileSync(target("hulls.bin"), bakeHulls(read));
