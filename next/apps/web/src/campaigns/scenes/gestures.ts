import { type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type Dab, type Point, placeOn, strokeTo } from "../../scenes/fog.ts";
import { panned, type View, zoomed } from "../../scenes/view.ts";

// What fingers, pens and mice do on the map of a scene. A token is dragged, the
// map is dragged when someone looks closer, and with the brush a drag paints.
// Two fingers always zoom, and end what one of them had begun.

/** `move`: tokens and the map. `paint`: the fog. `place`: a tap says where. */
export type Tool = "move" | "paint" | "place";

/** A hand that only taps still moves this far, in pixels. */
const STILL = 5;

type Gesture =
  | { kind: "token"; tokenId: string; offset: Point }
  | { kind: "map"; view: View }
  | { kind: "stroke"; dabs: readonly Dab[] };
type Touch = { readonly id: number; readonly from: Point; at: Point; moved: boolean; gesture: Gesture };
type Pinch = { readonly view: View; readonly distance: number; readonly middle: Point };

export type Dragged = { readonly tokenId: string; readonly to: Point };

export type OnMap = {
  /** A token was dragged to another place. */
  onDrop: (tokenId: string, to: Point) => void;
  /** A tap on a token. */
  onPick: (tokenId: string) => void;
  /** A tap on the map itself. */
  onTap: (at: Point) => void;
  onStroke: (dabs: readonly Dab[]) => void;
  /** Where a mouse or a pen is over the map, and nothing when it left. */
  onHover: (at: Point | undefined) => void;
};

export function useGestures({
  frame,
  layer,
  tool,
  still,
  brush,
  room,
  view,
  onView,
  placeOf,
  ...on
}: OnMap & {
  frame: RefObject<HTMLDivElement | null>;
  layer: RefObject<HTMLDivElement | null>;
  tool: Tool;
  /** Nothing can be changed now. Looking around still works. */
  still: boolean;
  /** How far a dab reaches. */
  brush: number;
  /** How many more dabs fit. */
  room: number;
  view: View;
  onView: (view: View) => void;
  placeOf: (tokenId: string) => Point | undefined;
}) {
  const touch = useRef<Touch>(undefined);
  const pinch = useRef<Pinch>(undefined);
  /** Where every finger is, in pixels of the page. */
  const fingers = useRef(new Map<number, Point>());
  const [dragged, setDragged] = useState<Dragged>();
  const [stroke, setStroke] = useState<readonly Dab[]>();

  const cancel = useCallback(() => {
    touch.current = undefined;
    setDragged(undefined);
    setStroke(undefined);
  }, []);

  // What had begun with another tool, or while something could still be changed, is over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these end it.
  useEffect(cancel, [tool, still, cancel]);

  const pixels = ({ clientX, clientY }: PointerEvent): Point => ({ x: clientX, y: clientY });
  function partOf(element: HTMLElement | null, { x, y }: Point): Point {
    const box = element?.getBoundingClientRect();
    if (!box?.width || !box.height) return { x: 0, y: 0 };
    return { x: (x - box.left) / box.width, y: (y - box.top) / box.height };
  }
  const onMap = (at: Point) => partOf(layer.current, at);
  const inFrame = (at: Point) => partOf(frame.current, at);

  function begin(event: PointerEvent, at: Point): Gesture {
    const tokenId = (event.target as Element).closest<HTMLElement>("[data-token]")?.dataset.token;
    const stands = tokenId === undefined ? undefined : placeOf(tokenId);
    if (tool === "move" && tokenId !== undefined && stands !== undefined && !still) {
      const { x, y } = onMap(at);
      return { kind: "token", tokenId, offset: { x: x - stands.x, y: y - stands.y } };
    }
    if (tool === "paint" && !still && room > 0) {
      const dabs = [{ ...placeOn(onMap(at)), r: brush }];
      setStroke(dabs);
      return { kind: "stroke", dabs };
    }
    return { kind: "map", view };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0) return;
    const at = pixels(event);
    fingers.current.set(event.pointerId, at);
    event.currentTarget.setPointerCapture(event.pointerId);
    const [one, two] = fingers.current.values();
    if (one && two) {
      cancel();
      if (fingers.current.size > 2) pinch.current = undefined;
      else pinch.current = { view, distance: distanceOf(one, two), middle: inFrame(middleOfTwo(one, two)) };
      return;
    }
    touch.current = { id: event.pointerId, from: at, at, moved: false, gesture: begin(event, at) };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>): void {
    const at = pixels(event);
    if (event.pointerType !== "touch") on.onHover(placeOn(onMap(at)));
    if (!fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, at);
    const [one, two] = fingers.current.values();
    if (one && two) {
      if (pinch.current) onView(pinched(pinch.current, distanceOf(one, two), inFrame(middleOfTwo(one, two))));
      return;
    }
    const now = touch.current;
    if (now === undefined || now.id !== event.pointerId) return;
    now.at = at;
    now.moved ||= distanceOf(now.from, at) > STILL;
    if (now.moved) goOn(now);
  }

  function goOn({ gesture, from, at }: Touch): void {
    if (gesture.kind === "token") setDragged({ tokenId: gesture.tokenId, to: target(gesture.offset, at) });
    else if (gesture.kind === "stroke") {
      gesture.dabs = strokeTo(gesture.dabs, onMap(at), room);
      setStroke(gesture.dabs);
    } else {
      const [start, end] = [inFrame(from), inFrame(at)];
      onView(panned(gesture.view, { x: end.x - start.x, y: end.y - start.y }));
    }
  }
  /** The middle of a token stays as far from the finger as it was. */
  const target = (offset: Point, at: Point): Point => {
    const { x, y } = onMap(at);
    return placeOn({ x: x - offset.x, y: y - offset.y });
  };

  function onPointerUp(event: PointerEvent<HTMLDivElement>): void {
    fingers.current.delete(event.pointerId);
    if (fingers.current.size === 0) pinch.current = undefined;
    const now = touch.current;
    if (now === undefined || now.id !== event.pointerId) return;
    const { gesture, moved, at } = now;
    cancel();
    if (gesture.kind === "stroke") on.onStroke(gesture.dabs);
    else if (moved && gesture.kind === "token") on.onDrop(gesture.tokenId, target(gesture.offset, at));
    else if (gesture.kind === "token") on.onPick(gesture.tokenId);
    else if (!moved && !still) on.onTap(placeOn(onMap(at)));
  }

  function onPointerCancel(event: PointerEvent<HTMLDivElement>): void {
    fingers.current.delete(event.pointerId);
    if (fingers.current.size === 0) pinch.current = undefined;
    cancel();
  }

  // Pinching on a trackpad comes as a wheel with Ctrl. Without it the page scrolls as ever.
  const latest = useRef({ view, onView });
  latest.current = { view, onView };
  useEffect(() => {
    const element = frame.current;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { left, top, width, height } = (element as HTMLElement).getBoundingClientRect();
      const at = { x: (event.clientX - left) / width, y: (event.clientY - top) / height };
      latest.current.onView(zoomed(latest.current.view, Math.exp(-event.deltaY / 100), at));
    };
    element?.addEventListener("wheel", onWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onWheel);
  }, [frame]);

  return {
    dragged,
    stroke,
    cancel,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onPointerLeave: () => on.onHover(undefined),
    },
  };
}

const distanceOf = (one: Point, two: Point) => Math.hypot(one.x - two.x, one.y - two.y);
const middleOfTwo = (one: Point, two: Point): Point => ({ x: (one.x + two.x) / 2, y: (one.y + two.y) / 2 });

/** What was between the two fingers stays there while they spread and move. */
function pinched({ view, distance, middle }: Pinch, now: number, at: Point): View {
  const closer = zoomed(view, distance === 0 ? 1 : now / distance, middle);
  return panned(closer, { x: at.x - middle.x, y: at.y - middle.y });
}
