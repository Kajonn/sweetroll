import type { Change, TableThrows } from "@sweetroll/contracts";
import { createDiceLaunch } from "@sweetroll/rules/dice";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Call } from "../api/call.ts";
import type { Fall } from "./stage.ts";
import { type Watching, watchThrows } from "./watching.ts";

const fake = vi.hoisted(() => ({
  watched: true,
  ours: "",
  shown: [] as { fall: unknown; corrected: Float32Array[]; land: () => void }[],
}));
vi.mock("./watched.ts", () => ({ isWatched: () => fake.watched }));
vi.mock("./physics.ts", () => ({
  startPhysics: async () => async () => ({ poses: new Float32Array(14), ticks: 1, faces: [1] }),
}));
vi.mock("./throwing.ts", () => ({
  isOurs: async (id: string) => id === fake.ours,
  soon: (coming: Promise<unknown>) => coming,
}));
vi.mock("./stage.ts", () => ({
  openStage: async () => ({
    show: (fall: unknown) => {
      const { promise: landed, resolve: land } = Promise.withResolvers<void>();
      const corrected: Float32Array[] = [];
      fake.shown.push({ fall, corrected, land });
      return { landed, correct: (poses: Float32Array) => corrected.push(poses), stop: land };
    },
  }),
}));

type Throw = TableThrows["throws"][number];
const NOW = "2026-12-31T12:00:00.000Z";
const ago = (ms: number) => new Date(Date.parse(NOW) - ms);
const thrown = (
  attemptId: string,
  { age = 100, ...over }: Partial<Throw> & { age?: number } = {},
): Throw => ({
  attemptId,
  characterId: "c1",
  actorId: "u1",
  audience: "campaign",
  color: "#ce5482",
  expiresAt: NOW,
  dice: [{ id: "@root:0", groupId: "@root", sides: 6 }],
  launch: createDiceLaunch(1, 7, ago(age)),
  settled: null,
  ...over,
});
const settled: Throw["settled"] = {
  tick: 90,
  rollId: "a1",
  dice: [
    { id: "@root:0", value: 6, position: { x: 1, y: 2, z: 3 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
  ],
};

let throws: Throw[];
let reads: number;
let tell: () => Promise<void>;
let watching: Watching;

beforeEach(() => {
  Object.assign(fake, { watched: true, ours: "", shown: [] });
  throws = [];
  reads = 0;
  const listeners = new Set<(change: Change) => void>();
  watching = watchThrows({
    campaignId: "t1",
    call: (async () => {
      reads += 1;
      return { throws, serverTime: NOW } satisfies TableThrows;
    }) as unknown as Call,
    listen: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  });
  tell = async () => {
    for (const listener of listeners) listener({ type: "physical_roll", id: "a1", revision: null });
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
});
afterEach(() => watching.stop());

const falls = () => fake.shown.map(({ fall }) => fall as Fall);
const colors = () => falls().map(({ color }) => color);
/** Whether something is done by now. */
const isDone = async (what: Promise<unknown>) => {
  const open = Symbol();
  return (await Promise.race([what, new Promise((resolve) => setTimeout(resolve, 5, open))])) !== open;
};

it("lets a throw fall once, from when it began, and tells of its roll when the dice lie", async () => {
  throws = [thrown("a1")];
  await tell();
  await tell();
  expect(colors()).toEqual(["#ce5482"]);
  const [{ startsAt } = { startsAt: Number.NaN }] = falls();
  expect(performance.now() - startsAt).toBeGreaterThanOrEqual(100);
  expect(performance.now() - startsAt).toBeLessThan(400);

  // Its thrower has the result before the dice lie here.
  throws = [thrown("a1", { settled })];
  await tell();
  const landed = watching.landed("a1");
  expect(await isDone(landed)).toBe(false);
  expect(fake.shown[0]?.corrected.map((poses) => [...poses])).toEqual([[1, 2, 3, 0, 0, 0, 1]]);
  fake.shown[0]?.land();
  expect(await isDone(landed)).toBe(true);
  expect(await isDone(watching.landed("another roll"))).toBe(true);
});

it("shows two at most, and nothing that is over, thrown here or thrown some other way", async () => {
  fake.ours = "mine";
  throws = [
    thrown("third", { color: "#000003" }),
    thrown("second", { color: "#000002" }),
    thrown("first", { color: "#000001" }),
    thrown("mine", { color: "#00000a" }),
    thrown("old", { color: "#00000b", age: 6000 }),
    thrown("done", { color: "#00000c", settled }),
    thrown("other", {
      color: "#00000d",
      launch: { ...thrown("x").launch, version: "another" as Throw["launch"]["version"] },
    }),
  ];
  await tell();
  expect(colors()).toEqual(["#000001", "#000002"]);
});

it("does not ask while nobody looks, and not after it was left", async () => {
  fake.watched = false;
  await tell();
  expect(reads).toBe(0);
  fake.watched = true;
  watching.stop();
  await tell();
  expect(reads).toBe(0);
});
