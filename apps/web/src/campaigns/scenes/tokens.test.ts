import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FogStroke } from "../../scenes/fog.ts";
import type { SceneChange } from "./scenes.ts";
import { nextLabel, seenBy, useMoves } from "./tokens.ts";

const token = (tokenId: string, x: number, y: number) => ({
  tokenId,
  label: tokenId,
  x,
  y,
  size: 0.1,
  visible: true,
  imageFileId: null,
});
const sceneWith = (...tokens: ReturnType<typeof token>[]) => ({ tokens }) as never;

it("says who sees a token", () => {
  const fog: FogStroke[] = [{ mode: "reveal", runs: [{ x: 0.2, y: 0.2, r: 0.1 }] }];
  expect(seenBy({ visible: true }, { x: 0.2, y: 0.2 }, fog)).toBe("seen");
  expect(seenBy({ visible: true }, { x: 0.8, y: 0.2 }, fog)).toBe("covered");
  expect(seenBy({ visible: false }, { x: 0.2, y: 0.2 }, fog)).toBe("gms");
});

it("counts tokens of the same kind", () => {
  expect(nextLabel("Goblin", ["Goblin"])).toBe("Goblin 2");
  expect(nextLabel("Goblin 2", ["Goblin", "Goblin 2", "Goblin 4"])).toBe("Goblin 3");
  expect(nextLabel("Wolf of the north", ["Wolf of the north"])).toBe("Wolf of the north 2");
});

describe("moving tokens", () => {
  let sent: { change: SceneChange; done: (went: boolean) => void }[];
  const change = (change: SceneChange) =>
    new Promise<boolean>((done) => {
      sent.push({ change, done });
    });
  const start = (...tokens: ReturnType<typeof token>[]) =>
    renderHook(({ scene }) => useMoves({ scene, change, onMoved: () => {} }), {
      initialProps: { scene: sceneWith(...tokens) },
    });
  const bodies = () => sent.map(({ change: { tokenId, body } }) => [tokenId, body]);

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("shows a token where it was put before the server has heard of it", async () => {
    const { result, rerender } = start(token("rowan", 0.1, 0.1));
    act(() => result.current.move("rowan", { x: 0.5, y: 0.5 }));
    expect(result.current.placeOf("rowan")).toEqual({ x: 0.5, y: 0.5 });
    act(() => result.current.move("rowan", { x: 0.6, y: 0.5 }));
    expect(bodies()).toEqual([
      ["rowan", { x: 0.5, y: 0.5 }],
      ["rowan", { x: 0.6, y: 0.5 }],
    ]);
    // The answer to the first move does not take the token back there.
    rerender({ scene: sceneWith(token("rowan", 0.5, 0.5)) });
    await act(async () => sent[0]?.done(true));
    expect(result.current.placeOf("rowan")).toEqual({ x: 0.6, y: 0.5 });
    // What was refused goes back to where the server has it.
    await act(async () => sent[1]?.done(false));
    expect(result.current.placeOf("rowan")).toMatchObject({ x: 0.5, y: 0.5 });
  });

  it("sends several small steps as one move, after a rest", () => {
    const { result } = start(token("rowan", 0.1, 0.1), token("wolf", 0.9, 0.9));
    for (let step = 0; step < 3; step += 1) act(() => result.current.step("rowan", { x: 0.1, y: 0 }));
    expect(result.current.placeOf("rowan")).toEqual({ x: 0.4, y: 0.1 });
    act(() => vi.advanceTimersByTime(699));
    expect(sent).toHaveLength(0);
    act(() => vi.advanceTimersByTime(1));
    expect(bodies()).toEqual([["rowan", { x: 0.4, y: 0.1 }]]);
    // Whoever goes on with another token is done with the first one.
    act(() => result.current.step("rowan", { x: 0.1, y: 0 }));
    act(() => result.current.step("wolf", { x: 0.2, y: 0 }));
    expect(bodies().at(-1)).toEqual(["rowan", { x: 0.5, y: 0.1 }]);
    expect(result.current.placeOf("wolf")).toEqual({ x: 1, y: 0.9 });
  });

  it("gives up steps that are taken back, and keeps those of someone who leaves", () => {
    const { result, unmount } = start(token("rowan", 0.1, 0.1));
    act(() => result.current.step("rowan", { x: 0.1, y: 0 }));
    act(() => result.current.takeBack());
    act(() => vi.advanceTimersByTime(5_000));
    expect(sent).toHaveLength(0);
    act(() => result.current.step("rowan", { x: 0.2, y: 0 }));
    unmount();
    expect(bodies()).toEqual([["rowan", { x: 0.3, y: 0.1 }]]);
  });

  it("gives way to another GM who moved the same token, and to nobody else", () => {
    const { result } = start(token("rowan", 0.1, 0.1));
    act(() => result.current.move("rowan", { x: 0.5, y: 0.5 }));
    const { fits } = sent[0]?.change ?? {};
    expect(fits?.(sceneWith(token("rowan", 0.1, 0.1), token("wolf", 0.2, 0.2)))).toBe(true);
    expect(fits?.(sceneWith(token("rowan", 0.3, 0.1)))).toBe(false);
    expect(fits?.(sceneWith())).toBe(false);
  });
});
