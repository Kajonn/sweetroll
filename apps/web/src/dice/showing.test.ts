import { describe, expect, it } from "vitest";
import type { Recording } from "./recording.ts";
import { showingOf } from "./showing.ts";
import { STILL_TICKS } from "./simulation.ts";

/** One die that moves one unit to the right with each tick, and stands on the floor. */
function moving(ticks: number, { turned = false } = {}): Recording {
  const poses = Float32Array.from({ length: ticks + 1 }, (_, tick) => tick).reduce<number[]>(
    (all, tick) => [...all, tick, 0, 1, 0, 0, 0, turned && tick % 2 ? -1 : 1],
    [],
  );
  return { poses: new Float32Array(poses), ticks, faces: [1] };
}
const placeAt = (recording: Recording, ms: number) => {
  const poses = new Float32Array(7);
  const opacity = showingOf(recording).at(ms, poses);
  return { x: poses[0], turn: poses[6], opacity };
};

describe("showing a throw", () => {
  it("takes as long as the dice take, and moves them evenly between two ticks", () => {
    const recording = moving(60 + STILL_TICKS);
    const { lies, gone } = showingOf(recording);
    expect(lies).toBeCloseTo(1000);
    expect(gone).toBeCloseTo(2750);
    expect(placeAt(recording, -100).x).toBe(0);
    expect(placeAt(recording, 500).x).toBeCloseTo(30);
    expect(placeAt(recording, 508).x).toBeCloseTo(30.48);
    expect(placeAt(recording, 9000)).toMatchObject({ x: 60 + STILL_TICKS, opacity: 0 });
  });

  it("falls faster when it would take too long", () => {
    const recording = moving(600);
    expect(showingOf(recording).lies).toBeCloseTo((4000 * (600 - STILL_TICKS)) / 600);
    expect(placeAt(recording, 2000).x).toBeCloseTo(300);
  });

  it("goes from a turn to the same one written in the other way without turning", () => {
    expect(placeAt(moving(60, { turned: true }), 8).turn).toBeCloseTo(1);
  });

  it("looks at where the dice come to lie, with room around them", () => {
    const poses = new Float32Array([0, 0, 9, 0, 0, 0, 1, 50, 50, 9, 0, 0, 0, 1]);
    const lying = new Float32Array([-2, 1, 1, 0, 0, 0, 1, 4, 3, 1, 0, 0, 0, 1]);
    const { view } = showingOf({ poses: new Float32Array([...poses, ...lying]), ticks: 1, faces: [1, 1] });
    expect(view).toMatchObject({ x: 1, y: 2 });
    expect(view.halfWidth).toBeCloseTo(4.4);
    expect(view.halfHeight).toBeCloseTo(2.4);
  });
});
