import { expect, it } from "vitest";
import { type Manifest, measure } from "./check-bundle.ts";

const manifest: Manifest = {
  "index.html": { file: "index.js", imports: ["_react.js"], dynamicImports: ["sheet.tsx"] },
  "_react.js": { file: "react.js" },
  "_shared.js": { file: "shared.js", imports: ["_react.js"] },
  "sheet.tsx": { file: "sheet.js", imports: ["_shared.js", "index.html"] },
};
const sizes: Record<string, number> = {
  "index.js": 1000,
  "react.js": 60000,
  "shared.js": 5000,
  "sheet.js": 9000,
};

it("counts what a route needs once, with the start of the app and not with other routes", () => {
  const found = measure(manifest, { "index.html": 61, "sheet.tsx": 70 }, (file) => sizes[file] ?? Number.NaN);
  expect(found).toEqual([
    { route: "index.html", kB: 61, budget: 61, files: 2, ok: true },
    { route: "sheet.tsx", kB: 75, budget: 70, files: 4, ok: false },
  ]);
});

it("finds a route that comes in too many files", () => {
  const found = (most: number) =>
    measure(manifest, { "sheet.tsx": 80 }, (file) => sizes[file] ?? Number.NaN, { "sheet.tsx": most });
  expect(found(4)[0]?.ok).toBe(true);
  expect(found(3)[0]?.ok).toBe(false);
});

it("refuses a budget for a route that is not there", () => {
  expect(() => measure(manifest, { "gone.tsx": 1 }, () => 0)).toThrow('no "gone.tsx"');
});
