import type { PreparedThrow, Settlement } from "@sweetroll/contracts";
import {
  closestPhysicalFace,
  createDiceLaunch,
  MOST_DICE,
  type Orientation,
  type PhysicalDieSides,
} from "@sweetroll/rules/dice";

// Lets simulated dice fall as a test wants them to.

export type Attempt = NonNullable<PreparedThrow["attempt"]>;

/** Some way to lie with this face up. */
function showing(sides: number, value: number): Orientation {
  for (let seed = 0; seed < 100; seed += 1) {
    for (const { orientation } of createDiceLaunch(MOST_DICE, seed, new Date(0)).bodies) {
      if (closestPhysicalFace(sides as PhysicalDieSides, orientation) === value) return orientation;
    }
  }
  throw new Error(`No way for a d${sides} to show ${value}.`);
}

/** The dice of a throw, all at rest with the same value. */
export const settledAt = ({ dice }: Pick<Attempt, "dice">, value: number): Settlement => ({
  tick: 180,
  dice: dice.map(({ id, sides }) => ({
    id,
    value,
    orientation: showing(sides, value),
    position: { x: 0, y: 0, z: 1 },
  })),
});
