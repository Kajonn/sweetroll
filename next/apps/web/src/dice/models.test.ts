// @vitest-environment node
import { readFile } from "node:fs/promises";
import { tray } from "@sweetroll/rules/dice";
import { expect, it } from "vitest";
import { readHulls } from "./hulls.ts";
import { readModels } from "./models.ts";
import { SHAPES, STEPS } from "./shapes.ts";

const file = async (name: string) =>
  new Uint8Array(await readFile(new URL(name, import.meta.url))).buffer as ArrayBuffer;

it("has every die, as large as the physics knows it", async () => {
  const models = readModels(await file("models.bin"));
  const hulls = readHulls(await file("hulls.bin"));
  const farthest = (numbers: ArrayLike<number>, stride: number) => {
    let most = 0;
    for (let at = 0; at < numbers.length; at += stride)
      most = Math.max(most, Math.hypot(numbers[at] ?? 0, numbers[at + 1] ?? 0, numbers[at + 2] ?? 0));
    return most;
  };
  expect([...models.keys()]).toEqual(SHAPES);
  for (const [sides, { corners, triangles, body }] of models) {
    expect(triangles.length / 3).toBeGreaterThan(body);
    expect(Math.max(...triangles)).toBe(corners.length / 4 - 1);
    const hull = farthest(hulls.get(sides) ?? [], 3);
    expect((farthest(corners, 4) / STEPS) * tray.modelScale).toBeCloseTo(hull, 2);
  }
});
