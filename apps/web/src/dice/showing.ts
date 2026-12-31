import { tray } from "@sweetroll/rules/dice";
import type { View } from "./painter.ts";
import type { Recording } from "./recording.ts";
import { POSE, STILL_TICKS } from "./simulation.ts";

// When the dice of a throw are where, for whoever looks at it.

/** Nobody waits longer than this for dice. A throw that takes longer falls faster, on every screen. */
const LONGEST_MS = 4_000;
/** Time to look at them where they lie. */
const REST_MS = 1_500;
const FADE_MS = 250;
/** Around the dice: half of the largest one, and some room. */
const MARGIN = 1.4;

export type Showing = {
  /** Milliseconds from the start until the dice lie, until they begin to go, and until they are gone. */
  readonly lies: number;
  readonly gone: number;
  readonly view: View;
  /** Puts where the dice are at this moment into `poses`, and says how much of them is to be seen. */
  at(ms: number, poses: Float32Array): number;
};

export function showingOf({ poses, ticks }: Recording): Showing {
  const size = poses.length / (ticks + 1);
  const all = (ticks * 1000) / tray.ticksPerSecond;
  const pace = Math.max(1, all / LONGEST_MS) * (tray.ticksPerSecond / 1000);
  const lies = (ticks - STILL_TICKS) / pace;
  const gone = lies + REST_MS + FADE_MS;
  return {
    lies,
    gone,
    view: viewOf(poses.subarray(ticks * size)),
    at(ms, into) {
      const now = Math.min(Math.max(ms, 0) * pace, ticks);
      const tick = Math.floor(now);
      const before = poses.subarray(tick * size, (tick + 1) * size);
      const after = tick === ticks ? before : poses.subarray((tick + 1) * size, (tick + 2) * size);
      between(before, after, now - tick, into);
      return Math.min(1, Math.max(0, (gone - ms) / FADE_MS));
    },
  };
}

/** What is to be seen: where the dice come to lie. */
function viewOf(end: Float32Array): View {
  const places = Array.from({ length: end.length / POSE }, (_, die) => die * POSE);
  const range = (axis: number) => {
    const all = places.map((at) => end[at + axis] ?? 0);
    const [least, most] = [Math.min(...all), Math.max(...all)];
    return { middle: (least + most) / 2, half: (most - least) / 2 + MARGIN };
  };
  const [across, along] = [range(0), range(1)];
  return { x: across.middle, y: along.middle, halfWidth: across.half, halfHeight: along.half };
}

/** A screen that draws more often than the physics counts sees the dice move evenly. */
function between(before: Float32Array, after: Float32Array, part: number, into: Float32Array): void {
  for (let at = 0; at < before.length; at += POSE) {
    let along = 0;
    for (let axis = 3; axis < POSE; axis++) along += (before[at + axis] ?? 0) * (after[at + axis] ?? 0);
    // The same turn can be written in two ways, and only one of them is near.
    const sign = along < 0 ? -1 : 1;
    let long = 0;
    for (let axis = 0; axis < POSE; axis++) {
      const to = (after[at + axis] ?? 0) * (axis < 3 ? 1 : sign);
      const value = (before[at + axis] ?? 0) * (1 - part) + to * part;
      into[at + axis] = value;
      if (axis >= 3) long += value * value;
    }
    for (let axis = 3; axis < POSE; axis++) into[at + axis] = (into[at + axis] ?? 0) / Math.sqrt(long);
  }
}
