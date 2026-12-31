import type { Scene } from "@sweetroll/contracts";
import { useEffect, useRef, useState } from "react";
import { isRevealed, type Point, placeOn } from "../../scenes/fog.ts";
import type { Dragged } from "./gestures.ts";
import type { SceneChange, SceneToken } from "./scenes.ts";

// The tokens of a scene while someone moves them.

/** A token that does not stand anywhere yet. */
export type NewToken = {
  readonly label: string;
  readonly visible: boolean;
  readonly imageFileId: string | null;
  readonly size: number;
};

export type Seen = "seen" | "covered" | "gms";
/** Who sees a token that stands somewhere. */
export const seenBy = ({ visible }: { visible: boolean }, at: Point, fog: Scene["fog"]): Seen =>
  visible ? (isRevealed(fog, at) ? "seen" : "covered") : "gms";

/** What the next one of the same kind is called: Goblin, Goblin 2, Goblin 3. */
export function nextLabel(label: string, taken: readonly string[]): string {
  const kind = label.replace(/\s+\d+$/, "");
  for (let number = 2; ; number += 1) if (!taken.includes(`${kind} ${number}`)) return `${kind} ${number}`;
}

const REST_MS = 700;
const without = (places: ReadonlyMap<string, Point>, tokenId: string) =>
  new Map([...places].filter(([id]) => id !== tokenId));

/**
 * Where the tokens stand on this screen, which is ahead of the server while a
 * move is on its way. Several small steps are one move, sent after a rest.
 */
export function useMoves({
  scene,
  change,
  onMoved,
}: {
  scene: Scene;
  change: (change: SceneChange) => Promise<boolean>;
  onMoved: (token: SceneToken) => void;
}) {
  const [ahead, setAhead] = useState<ReadonlyMap<string, Point>>(new Map());
  const [steps, setSteps] = useState<Dragged>();
  const tokenOf = (tokenId: string) => scene.tokens.find((token) => token.tokenId === tokenId);
  const stands = (tokenId: string): Point | undefined => ahead.get(tokenId) ?? tokenOf(tokenId);

  function move(tokenId: string, to: Point): void {
    setSteps((now) => (now?.tokenId === tokenId ? undefined : now));
    const [token, from] = [tokenOf(tokenId), stands(tokenId)];
    if (token === undefined || from === undefined || (from.x === to.x && from.y === to.y)) return;
    setAhead((places) => new Map(places).set(tokenId, to));
    void change({
      route: "PATCH /scenes/{sceneId}/tokens/{tokenId}",
      tokenId,
      body: { x: to.x, y: to.y },
      // Where another GM put it meanwhile counts for more.
      fits: ({ tokens }) =>
        tokens.some((now) => now.tokenId === tokenId && now.x === from.x && now.y === from.y),
      onDone: () => onMoved(token),
    }).then(() =>
      // A later move of the same token is still on its way.
      setAhead((places) => (places.get(tokenId) === to ? without(places, tokenId) : places)),
    );
  }

  const settle = () => steps && move(steps.tokenId, steps.to);
  const settleNow = useRef(settle);
  settleNow.current = settle;
  useEffect(() => {
    if (steps === undefined) return;
    const timer = setTimeout(() => settleNow.current(), REST_MS);
    return () => clearTimeout(timer);
  }, [steps]);
  // Whoever leaves in the middle of a move meant it.
  useEffect(() => () => settleNow.current(), []);

  return {
    /** Where a token is drawn. */
    placeOf: (tokenId: string) => (steps?.tokenId === tokenId ? steps.to : stands(tokenId)),
    move,
    /** Moves a token a little further. */
    step(tokenId: string, by: Point): void {
      const from = steps?.tokenId === tokenId ? steps.to : stands(tokenId);
      if (from === undefined) return;
      if (steps && steps.tokenId !== tokenId) settle();
      setSteps({ tokenId, to: placeOn({ x: from.x + by.x, y: from.y + by.y }) });
    },
    settle,
    /** Takes back the steps that were not sent yet. */
    takeBack: () => setSteps(undefined),
    stepping: steps !== undefined,
  };
}

const STEPS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
/** What an arrow key means on the map, with Shift five times as far. */
export function stepOf(
  { key, shiftKey }: { key: string; shiftKey: boolean },
  size: number,
): Point | undefined {
  const way = STEPS[key];
  const length = shiftKey ? size * 5 : size;
  return way && { x: way.x * length, y: way.y * length };
}
