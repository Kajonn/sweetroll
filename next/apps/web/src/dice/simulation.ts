import type { RigidBody, World } from "@dimforge/rapier3d-deterministic";
import {
  closestPhysicalFace,
  type DiceLaunch,
  type PhysicalDieSides,
  randomSequence,
  readPhysicalFace,
  simulationVersion,
  tray,
} from "@sweetroll/rules/dice";
import type { Rapier } from "./rapier.ts";

// How dice fall. Every device computes the same from the same launch, to the
// last bit, so whoever watches a throw sees it end as it does for the person
// who threw. That holds only while nothing here changes: another number or
// another order needs another simulation version, on the server too.

export type Die = { readonly id: string; readonly sides: PhysicalDieSides };
/** The corners of each die, as large as it lies in the tray. */
export type Hulls = ReadonlyMap<PhysicalDieSides, Float32Array>;

/** Where a die is: its place, and how it is turned. */
export const POSE = 7;
/** A die lies when it kept still for this long. */
export const STILL_TICKS = 18;
const MAX_TICKS = 1200;
const COCKED_TICKS = 30;
const MAX_RETRIES = 3;

type Falling = Die & { body: RigidBody; still: number; cocked: number; retries: number };

export type Simulation = {
  readonly tick: number;
  readonly status: "rolling" | "settled" | "unsettled";
  step(): void;
  /** Where every die is, one after the other. */
  poses(into: Float32Array, at: number): void;
  /** What each die shows. */
  faces(): number[];
  /** Everything that decides how it goes on, to compare two of them. */
  snapshot(): Uint8Array;
  free(): void;
};

const squared = ({ x, y, z }: { x: number; y: number; z: number }) => x * x + y * y + z * z;

export function createSimulation(
  rapier: Rapier,
  hulls: Hulls,
  dice: readonly Die[],
  launch: DiceLaunch,
): Simulation {
  if (launch.version !== simulationVersion) throw new Error("Another version of the simulation is needed.");
  if (dice.length === 0 || launch.bodies.length !== dice.length)
    throw new Error("The launch has other dice.");
  const shapes = new Map(
    [...new Set(dice.map(({ sides }) => sides))].map((sides) => {
      const corners = hulls.get(sides);
      const shape = corners && rapier.ColliderDesc.convexHull(corners);
      if (!shape) throw new Error(`There is no shape for a d${sides}.`);
      return [sides, shape.setFriction(0.65).setRestitution(0.27)] as const;
    }),
  );
  const world = new rapier.World({ x: 0, y: 0, z: -19.62 });
  world.timestep = 1 / tray.ticksPerSecond;
  world.numSolverIterations = 6;
  buildTray(rapier, world);
  // In the order of the launch: it decides which contact is solved first.
  const falling = dice.map((die, at): Falling => {
    const { position, orientation, linearVelocity, angularVelocity } = launch.bodies[
      at
    ] as (typeof launch.bodies)[0];
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setRotation(orientation)
        .setLinvel(linearVelocity.x, linearVelocity.y, linearVelocity.z)
        .setAngvel(angularVelocity)
        .setCcdEnabled(true)
        .setLinearDamping(0.32)
        .setAngularDamping(0.44),
    );
    const shape = shapes.get(die.sides);
    if (shape) world.createCollider(shape, body);
    return { ...die, body, still: 0, cocked: 0, retries: 0 };
  });

  let tick = 0;
  let status: Simulation["status"] = "rolling";
  return {
    get tick() {
      return tick;
    },
    get status() {
      return status;
    },
    step() {
      world.step();
      tick += 1;
      for (const die of falling) follow(die, launch.seed);
      if (falling.every(({ still }) => still >= STILL_TICKS)) status = "settled";
      else if (tick >= MAX_TICKS) status = "unsettled";
    },
    poses(into, at) {
      for (const [place, { body }] of falling.entries()) {
        const { x, y, z } = body.translation();
        const turn = body.rotation();
        into.set([x, y, z, turn.x, turn.y, turn.z, turn.w], at + place * POSE);
      }
    },
    faces: () =>
      falling.map(({ sides, body }) => {
        const face = closestPhysicalFace(sides, body.rotation());
        if (face === null) throw new Error("A die is turned in no way at all.");
        return face;
      }),
    snapshot() {
      const engine = world.takeSnapshot();
      const all = new Uint8Array(engine.length + 4 * (1 + 3 * falling.length));
      all.set(engine);
      const counts = new DataView(all.buffer, engine.length);
      counts.setUint32(0, tick, true);
      for (const [place, { still, cocked, retries }] of falling.entries())
        for (const [at, count] of [still, cocked, retries].entries())
          counts.setUint32(4 + 12 * place + 4 * at, count, true);
      return all;
    },
    free: () => world.free(),
  };
}

function buildTray(rapier: Rapier, world: World): void {
  const { halfWidth: w, halfHeight: h } = tray;
  const wall = (x: number, y: number, z: number, dx: number, dy: number, dz: number) =>
    world.createCollider(
      rapier.ColliderDesc.cuboid(dx, dy, dz).setTranslation(x, y, z).setFriction(0.7).setRestitution(0.28),
    );
  wall(0, 0, -0.5, w + 1, h + 1, 0.5);
  wall(-w - 0.5, 0, 4, 0.5, h + 1, 4);
  wall(w + 0.5, 0, 4, 0.5, h + 1, 4);
  wall(0, -h - 0.5, 4, w, 0.5, 4);
  wall(0, h + 0.5, 4, w, 0.5, 4);
}

/** Counts for how long a die lies, and throws one that leans against something again. */
function follow(die: Falling, seed: number): void {
  const { body } = die;
  const isStill = squared(body.linvel()) < 0.045 ** 2 && squared(body.angvel()) < 0.09 ** 2;
  // One that still leans after its last throw counts as what is closest to up.
  const isReadable =
    isStill && (die.retries >= MAX_RETRIES || readPhysicalFace(die.sides, body.rotation()) !== null);
  die.still = isReadable ? die.still + 1 : 0;
  die.cocked = isStill && !isReadable ? die.cocked + 1 : 0;
  if (die.cocked >= COCKED_TICKS) throwAgain(die, seed);
}

/** Each die has numbers of its own, so nothing else at the table changes them. */
function throwAgain(die: Falling, seed: number): void {
  let key = seed;
  for (let at = 0; at < die.id.length; at++) key = Math.imul(key ^ die.id.charCodeAt(at), 16777619);
  die.retries += 1;
  const random = randomSequence(key ^ die.retries);
  const { x, y, z } = die.body.translation();
  die.body.setTranslation({ x, y, z: z + 1.5 }, true);
  die.body.setLinvel({ x: random() * 3 - 1.5, y: random() * 3 - 1.5, z: 2 }, true);
  die.body.setAngvel({ x: random() * 18 - 9, y: random() * 18 - 9, z: random() * 18 - 9 }, true);
  die.cocked = 0;
}
