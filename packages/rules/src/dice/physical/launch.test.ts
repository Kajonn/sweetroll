import { expect, it } from "vitest";
import { createDiceLaunch, MOST_DICE } from "./launch.ts";

it("round-trips the starting state of a full tray exactly as float32 JSON", () => {
  const launch = createDiceLaunch(MOST_DICE, 0, new Date(0));
  expect(launch.bodies).toHaveLength(MOST_DICE);
  expect(JSON.parse(JSON.stringify(launch))).toEqual(launch);
  for (const body of launch.bodies) {
    for (const vector of Object.values(body)) {
      for (const component of Object.values(vector)) expect(component).toBe(Math.fround(component));
    }
    const { x, y, z, w } = body.orientation;
    expect(x * x + y * y + z * z + w * w).toBeCloseTo(1, 6);
  }
  expect(createDiceLaunch(MOST_DICE, 1, new Date(0)).bodies).not.toEqual(launch.bodies);
});
