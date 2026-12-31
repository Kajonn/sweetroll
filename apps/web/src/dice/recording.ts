import type { DiceLaunch } from "@sweetroll/rules/dice";
import type { Rapier } from "./rapier.ts";
import { createSimulation, type Die, type Hulls, POSE } from "./simulation.ts";

// A throw is computed as a whole before it is shown, which takes less time
// than one picture for a few dice and a moment for a hundred. So the page
// knows from the start where the dice come to lie.

export type Throw = { readonly dice: readonly Die[]; readonly launch: DiceLaunch };

export type Recording = {
  /** Every die at every tick, from the start until all lie. */
  readonly poses: Float32Array;
  /** The tick at which all lie. */
  readonly ticks: number;
  /** What each die shows in the end. */
  readonly faces: readonly number[];
};

/** Undefined when the dice do not come to rest. */
export function record(rapier: Rapier, hulls: Hulls, { dice, launch }: Throw): Recording | undefined {
  const simulation = createSimulation(rapier, hulls, dice, launch);
  try {
    const size = dice.length * POSE;
    let poses = new Float32Array(size * 256);
    simulation.poses(poses, 0);
    while (simulation.status === "rolling") {
      simulation.step();
      const at = simulation.tick * size;
      if (at === poses.length) {
        const longer = new Float32Array(poses.length * 2);
        longer.set(poses);
        poses = longer;
      }
      simulation.poses(poses, at);
    }
    if (simulation.status !== "settled") return undefined;
    const ticks = simulation.tick;
    return { poses: poses.slice(0, (ticks + 1) * size), ticks, faces: simulation.faces() };
  } finally {
    simulation.free();
  }
}
