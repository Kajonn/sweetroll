import type { PlayedSample } from "@sweetroll/contracts";
import { expect, it } from "vitest";
import { ApiError } from "../../api/call.ts";
import { SamplePlayer } from "./player.ts";

type Asked = Parameters<ConstructorParameters<typeof SamplePlayer>[0]>[0];

const view = { sheets: [], entries: [], fields: {}, resources: {}, availableActions: [] };
const answer = (sample: string, rest: Partial<PlayedSample> = {}) =>
  ({ entityId: "hero", sample, view, fresh: false, decks: {}, ...rest }) as unknown as PlayedSample;

/** A player and what it asks for. The answers count up, and one of them can be replaced. */
function playing(replace: (asked: Asked, number: number) => PlayedSample | undefined = () => undefined) {
  const asked: Asked[] = [];
  const player = new SamplePlayer(async (body) => {
    asked.push(body);
    return replace(body, asked.length) ?? answer(`sample ${asked.length}`);
  });
  const settled = () => expect.poll(() => player.get().busy).toBe(false);
  return { player, asked, settled };
}
const setMight = { kind: "setField", fieldId: "might", value: 3 } as const;

it("sends each change with the character that the one before left", async () => {
  const { player, asked, settled } = playing();
  player.follow(1);
  player.run(setMight);
  player.run({ ...setMight, value: 4 });
  await expect.poll(() => asked.length).toBe(3);
  await settled();
  expect(asked).toEqual([
    {},
    { sample: "sample 1", change: setMight },
    { sample: "sample 2", change: { ...setMight, value: 4 } },
  ]);
});

it("asks again only when the draft has changed", async () => {
  const { player, asked, settled } = playing();
  player.follow(1);
  player.follow(1);
  player.follow(2);
  await expect.poll(() => asked.length).toBe(2);
  await settled();
  expect(asked[1]).toEqual({ sample: "sample 1" });
});

it("starts with another character", async () => {
  const { player, asked } = playing();
  player.follow(1);
  player.start({ entityId: "wolf", presetId: "old_wolf" });
  player.start();
  await expect.poll(() => asked.length).toBe(3);
  expect(asked[1]).toEqual({ entityId: "wolf", presetId: "old_wolf" });
  expect(asked[2]).toEqual({ entityId: "wolf", presetId: "old_wolf" });
});

it("goes on after a change that was refused", async () => {
  const { player, asked, settled } = playing((_, number) => {
    if (number === 2) throw new ApiError("unreachable", "", 0);
    return undefined;
  });
  player.follow(1);
  player.run(setMight);
  await expect.poll(() => player.get().refusal?.code).toBe("unreachable");
  player.retry();
  await expect.poll(() => asked.length).toBe(3);
  await settled();
  expect(player.get().refusal).toBeUndefined();
  expect(asked[2]).toEqual({ sample: "sample 1" });
});

it("goes on after a fault of its own", async () => {
  const { player, asked } = playing((_, number) => {
    if (number === 1) throw new TypeError("a fault");
    return undefined;
  });
  player.follow(1);
  player.retry();
  await expect.poll(() => asked.length).toBe(2);
});

it("forgets the rolls when the character had to start anew", async () => {
  const roll = { rollId: "r1", output: "7", total: 7 } as unknown as NonNullable<PlayedSample["roll"]>;
  const { player } = playing((_, number) => {
    if (number === 2) return answer("rolled", { roll });
    if (number === 3) return answer("new", { fresh: true });
    return undefined;
  });
  player.follow(1);
  player.run({ kind: "act", actionId: "strike", inputs: {} });
  await expect.poll(() => player.get().rolls).toEqual([{ rollId: "r1", output: "7", total: 7 }]);
  expect(player.get().result?.roll?.total).toBe(7);
  player.follow(2);
  await expect.poll(() => player.get().rolls).toEqual([]);
  expect(player.get().result).toBeUndefined();
});
