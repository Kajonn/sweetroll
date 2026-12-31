import { createDiceLaunch, type PhysicalDieSides } from "@sweetroll/rules/dice";
import type { Rapier } from "./rapier.ts";
import type { Throw } from "./recording.ts";
import expected from "./replay.json" with { type: "json" };
import { SHAPES } from "./shapes.ts";
import { createSimulation, type Hulls } from "./simulation.ts";

// Throws with the digest of the whole simulation at some of their ticks, as
// the first version of the app computed them. Every browser and every later
// version has to come to the same, or people at one table see other dice.

const thrown = (name: keyof typeof expected, shapes: readonly PhysicalDieSides[], seed: number) => ({
  name,
  ...expected[name],
  thrown: {
    dice: shapes.map((sides, at) => ({ id: `pool:${at}`, sides })),
    launch: createDiceLaunch(shapes.length, seed, new Date(0)),
  } satisfies Throw,
});

export const REPLAYS = [
  ...SHAPES.map((sides) => thrown(`d${sides}` as keyof typeof expected, [sides], 91271 + sides)),
  thrown("mixed", SHAPES, 1234),
  thrown(
    "pool20",
    Array.from({ length: 20 }, (_, at) => SHAPES[at % SHAPES.length] as PhysicalDieSides),
    712345,
  ),
];

const digest = async (bytes: Uint8Array<ArrayBuffer>) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/** What this device comes to for one of them, to be the same as its `digests` and `faces`. */
export async function replay(
  rapier: Rapier,
  hulls: Hulls,
  { thrown: { dice, launch }, digests }: (typeof REPLAYS)[number],
): Promise<{ digests: Record<string, string>; faces: number[] }> {
  const simulation = createSimulation(rapier, hulls, dice, launch);
  try {
    const found: Record<string, string> = {};
    for (const tick of Object.keys(digests)) {
      while (simulation.tick < Number(tick) && simulation.status === "rolling") simulation.step();
      found[simulation.tick] = await digest(simulation.snapshot() as Uint8Array<ArrayBuffer>);
    }
    return { digests: found, faces: simulation.faces() };
  } finally {
    simulation.free();
  }
}
