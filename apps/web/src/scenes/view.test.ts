import { expect, it } from "vitest";
import { CLOSEST, middleOf, panned, showing, WHOLE, zoomed } from "./view.ts";

it("keeps what is under the fingers where it is while it comes closer", () => {
  const view = zoomed(WHOLE, 2, { x: 0.25, y: 0.75 });
  expect(view).toEqual({ zoom: 2, x: 0.125, y: 0.375 });
  expect(zoomed(view, 0.5, { x: 0.25, y: 0.75 })).toEqual(WHOLE);
});

it("never shows what is not on the map", () => {
  expect(zoomed(WHOLE, 0.1)).toEqual(WHOLE);
  expect(zoomed(WHOLE, 100).zoom).toBe(CLOSEST);
  expect(panned(WHOLE, { x: 0.4, y: -0.4 })).toEqual(WHOLE);
  expect(panned({ zoom: 2, x: 0.2, y: 0.2 }, { x: 1, y: -1 })).toEqual({ zoom: 2, x: 0, y: 0.5 });
  expect(zoomed({ zoom: 4, x: 0.75, y: 0 }, 0.5)).toEqual({ zoom: 2, x: 0.5, y: 0 });
});

it("goes to a place only when it is not in sight", () => {
  const view = { zoom: 2, x: 0, y: 0 };
  expect(showing(view, { x: 0.4, y: 0.4 })).toBe(view);
  const there = showing(view, { x: 0.7, y: 0.4 });
  expect(there.x).toBeCloseTo(0.45);
  expect(middleOf(there).x).toBeCloseTo(0.7);
});
