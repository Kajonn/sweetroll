import type { PreparedThrow } from "@sweetroll/contracts";
import { createDiceLaunch } from "@sweetroll/rules/dice";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Call } from "../api/call.ts";
import type { Order, Thrown } from "../sync/commands.ts";
import type { Recording } from "./recording.ts";
import { isOurs, throwDice } from "./throwing.ts";

const fake = vi.hoisted(() => ({
  compute: undefined as undefined | (() => Promise<unknown>),
  shown: 0,
  watched: true,
}));
vi.mock("./physics.ts", () => ({
  startPhysics: async () => fake.compute ?? Promise.reject(new Error("no physics here")),
}));
vi.mock("./watched.ts", () => ({ isWatched: () => fake.watched }));
vi.mock("./stage.ts", () => ({
  openStage: async () => ({
    show: () => {
      fake.shown += 1;
      return { landed: Promise.resolve(), correct() {}, stop() {} };
    },
  }),
}));

const attempt: NonNullable<PreparedThrow["attempt"]> = {
  attemptId: "a1",
  dice: [{ id: "@root:0", groupId: "@root", sides: 6 }],
  launch: createDiceLaunch(1, 7, new Date(0)),
  color: "#336699",
  audience: "campaign",
  expiresAt: new Date(60_000).toISOString(),
};
const recording: Recording = {
  poses: new Float32Array([0, 0, 9, 0, 0, 0, 1, 1, 2, 1, 0, 0, 0, 1]),
  ticks: 1,
  faces: [6],
};
const settlement = {
  tick: 1,
  dice: [
    { id: "@root:0", value: 6, position: { x: 1, y: 2, z: 1 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
  ],
};

const refusal = (code: string, status: number) => new ApiError(code, "", status);
let kept: Thrown[];
let asked: string[];
/** A roll of a character, with what the server says to each question. */
function order(answers: Record<string, unknown> = {}, over: Partial<Order> = {}): Order {
  const call = async (route: string, input: { body: unknown }) => {
    const name = route.split("/").at(-1)?.replace(/[{}]/g, "") ?? "";
    asked.push(name === "complete" ? `complete ${JSON.stringify(input.body)}` : name);
    const answer =
      name in answers ? answers[name] : name === "physical-rolls" ? { attempt } : { revision: 2 };
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return {
    call: call as unknown as Call,
    characterId: "c1",
    command: { kind: "act", actionId: "strike" },
    meta: { expectedRevision: 1, idempotencyKey: "k" },
    play: undefined,
    thrown: undefined,
    keep: async (thrown) => void kept.push(thrown),
    left: new AbortController().signal,
    ...over,
  };
}

beforeEach(() => {
  kept = [];
  asked = [];
  Object.assign(fake, { compute: async () => recording, shown: 0, watched: true });
});

const completed = `complete ${JSON.stringify(settlement)}`;

describe("throwing dice", () => {
  it("keeps how they fell, and then tells the server", async () => {
    await throwDice(order(), true);
    expect(asked).toEqual(["physical-rolls", completed]);
    expect(kept).toEqual([{ attemptId: "a1", settlement }]);
    expect(fake.shown).toBe(1);
    expect(await isOurs("a1")).toBe(true);
    expect(await isOurs("a2")).toBe(false);
  });

  it("tells the same again when it is sent once more, without another throw", async () => {
    await throwDice(order({}, { thrown: { attemptId: "a1", settlement } }), true);
    expect(asked).toEqual([completed]);
    expect(fake.shown).toBe(0);
  });

  it("rolls the ordinary way when the server has no throw for it", async () => {
    await throwDice(order({ "physical-rolls": { attempt: null } }), true);
    expect(asked).toEqual(["physical-rolls", "actionId"]);
  });

  it("rolls the ordinary way when the dice cannot fall here", async () => {
    fake.compute = undefined;
    await throwDice(order(), true);
    fake.compute = async () => undefined;
    await throwDice(order(), true);
    const other = { ...attempt, launch: { ...attempt.launch, version: "another" } };
    await throwDice(order({ "physical-rolls": { attempt: other } }), true);
    expect(asked).toEqual(Array(3).fill(["physical-rolls", "actionId"]).flat());
    expect(kept).toEqual([]);
  });

  it("rolls the ordinary way when the server refuses the throw", async () => {
    await throwDice(order({ complete: refusal("conflict", 409) }), true);
    await throwDice(order({ "physical-rolls": refusal("not_found", 404) }), true);
    expect(asked).toEqual(["physical-rolls", completed, "actionId", "physical-rolls", "actionId"]);
  });

  it("leaves it to the queue when the server may have heard of it", async () => {
    const lost = refusal("unreachable", 0);
    await expect(throwDice(order({ complete: lost }), true)).rejects.toBe(lost);
    const signedOut = refusal("unauthenticated", 401);
    await expect(throwDice(order({ "physical-rolls": signedOut }), true)).rejects.toBe(signedOut);
    expect(asked).toEqual(["physical-rolls", completed, "physical-rolls"]);
  });

  it("throws for the others at a table, though nobody looks here", async () => {
    const play = { character: { campaign: { campaignId: "t1" } }, view: { actions: [] } };
    await throwDice(
      order(
        {},
        {
          play: play as unknown as Order["play"],
          command: { kind: "push", rollId: "r1", actionId: "strike" },
        },
      ),
      false,
    );
    expect(asked).toEqual(["physical-rolls", completed]);
    expect(fake.shown).toBe(0);
  });

  it("does not throw at home when nobody looks", async () => {
    await throwDice(order(), false);
    fake.watched = false;
    await throwDice(order(), true);
    expect(asked).toEqual(["actionId", "actionId"]);
  });
});
