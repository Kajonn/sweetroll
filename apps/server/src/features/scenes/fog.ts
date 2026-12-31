import type { FogStroke } from "@sweetroll/contracts";

// The fog of a scene: strokes of round dabs that reveal or conceal. Everything
// starts concealed, and the last dab that covers a point decides. Places and
// radii are parts of the map's width and height, so a dab is as wide on the
// map as the map is.

export type Dab = FogStroke["runs"][number];
export type Point = { readonly x: number; readonly y: number };

export function covers({ x, y, r }: Dab, point: Point): boolean {
  const dx = point.x - x;
  const dy = point.y - y;
  return dx * dx + dy * dy <= r * r;
}

const CORNERS: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
];

/** A dab that covers the whole map: whatever was drawn before it makes no difference any more. */
export const coverAll = ({ runs }: FogStroke): Dab | undefined =>
  runs.find((dab) => CORNERS.every((corner) => covers(dab, corner)));

/** Whether a point is revealed after a stroke. */
export const revealedAfter = (stroke: FogStroke, point: Point, before: boolean): boolean =>
  stroke.runs.some((dab) => covers(dab, point)) ? stroke.mode === "reveal" : before;
