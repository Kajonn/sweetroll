// @vitest-environment node
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { closestPhysicalFace, createDiceLaunch, MOST_DICE, readPhysicalFace } from "@sweetroll/rules/dice";
import { beforeAll, describe, expect, it } from "vitest";
import { readHulls } from "./hulls.ts";
import { type Rapier, startRapier } from "./rapier.ts";
import { type Recording, record, type Throw } from "./recording.ts";
import { REPLAYS, replay } from "./replay.ts";
import { type Hulls, POSE, STILL_TICKS } from "./simulation.ts";

let rapier: Rapier;
let hulls: Hulls;
beforeAll(async () => {
  const program = createRequire(import.meta.url).resolve(
    "@dimforge/rapier3d-deterministic/rapier_wasm3d_bg.wasm",
  );
  rapier = await startRapier(new Uint8Array(await readFile(program)));
  hulls = readHulls(new Uint8Array(await readFile(new URL("hulls.bin", import.meta.url))).buffer);
});

const thrown = (sides: 6 | 20, count: number, seed: number): Throw => ({
  dice: Array.from({ length: count }, (_, at) => ({ id: `@root:${at}`, sides })),
  launch: createDiceLaunch(count, seed, new Date(0)),
});

const poseAt = ({ poses }: Recording, dice: number, tick: number, die = 0) => {
  const [x = 0, y = 0, z = 0, qx = 0, qy = 0, qz = 0, qw = 0] = poses.subarray(
    (tick * dice + die) * POSE,
    (tick * dice + die + 1) * POSE,
  );
  return { place: { x, y, z }, turn: { x: qx, y: qy, z: qz, w: qw } };
};

describe("a throw", () => {
  it.each(REPLAYS)("falls as it always did: $name", async (known) => {
    const { digests, faces } = known;
    expect(await replay(rapier, hulls, known)).toEqual({ digests, faces });
  });

  it("is told from the start until all dice lie", () => {
    for (const { thrown, faces, digests } of REPLAYS) {
      const recording = record(rapier, hulls, thrown);
      const count = thrown.dice.length;
      expect(recording?.faces).toEqual(faces);
      expect(recording?.ticks).toBe(Math.max(...Object.keys(digests).map(Number)));
      if (recording === undefined) return;
      expect(recording.poses).toHaveLength((recording.ticks + 1) * count * POSE);
      for (const [at, { sides }] of thrown.dice.entries()) {
        const start = poseAt(recording, count, 0, at);
        expect(start.place).toEqual(thrown.launch.bodies[at]?.position);
        const end = poseAt(recording, count, recording.ticks, at);
        expect(readPhysicalFace(sides, end.turn)).toBe(faces[at]);
        // What someone sees when the result is asked for is what stays.
        expect(
          closestPhysicalFace(sides, poseAt(recording, count, recording.ticks - STILL_TICKS, at).turn),
        ).toBe(faces[at]);
      }
    }
  });

  it("has dice that push each other", () => {
    const { dice, launch } = thrown(6, 2, 27);
    const bodies = launch.bodies.map((_, at) => ({
      position: { x: at === 0 ? -0.9 : 0.9, y: 0, z: 4 },
      linearVelocity: { x: at === 0 ? 5 : -5, y: 0, z: 0 },
      angularVelocity: { x: 0, y: 0, z: 0 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    }));
    const pair = record(rapier, hulls, { dice, launch: { ...launch, bodies } });
    const alone = record(rapier, hulls, {
      dice: dice.slice(0, 1),
      launch: { ...launch, bodies: bodies.slice(0, 1) },
    });
    if (!pair || !alone) throw new Error("The dice do not come to rest.");
    expect(poseAt(pair, 2, 3)).toEqual(poseAt(alone, 1, 3));
    expect(poseAt(pair, 2, 14).place.z).toBeGreaterThan(2);
    expect(poseAt(pair, 2, 14).place.x).toBeLessThan(poseAt(alone, 1, 14).place.x - 0.2);
  });

  it("counts a die that still leans after it was thrown again by what is closest to up", () => {
    // No side of this shape can point a number of a d6 straight up.
    const tetrahedron = Float32Array.from([1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1], (value) => value * 0.6);
    const recording = record(rapier, new Map([[6, tetrahedron]]), thrown(6, 1, 159));
    if (!recording) throw new Error("The die does not come to rest.");
    const { turn } = poseAt(recording, 1, recording.ticks);
    expect(readPhysicalFace(6, turn)).toBeNull();
    expect(recording.faces).toEqual([closestPhysicalFace(6, turn)]);
  });

  it.each([1868799082, 3444386514, 3820079113, 2218061803, 703393030])(
    "ends also when a die of many leans (seed %i)",
    (seed) => {
      expect(record(rapier, hulls, thrown(6, 20, seed))?.faces).toHaveLength(20);
    },
  );

  it("has as many dice as the server prepares", () => {
    expect(record(rapier, hulls, thrown(6, MOST_DICE, 7))?.faces).toHaveLength(MOST_DICE);
  });
});
