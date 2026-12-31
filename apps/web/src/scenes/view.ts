import type { Point } from "./fog.ts";

// What of a map its frame shows. At zoom 1 the map fills the frame.

export type View = {
  readonly zoom: number;
  /** The place on the map that is in the corner of the frame, as parts of its width and height. */
  readonly x: number;
  readonly y: number;
};

export const WHOLE: View = { zoom: 1, x: 0, y: 0 };
export const CLOSEST = 8;

const MIDDLE: Point = { x: 0.5, y: 0.5 };

/** The map never leaves its frame. */
function within({ zoom, x, y }: View): View {
  const most = 1 - 1 / zoom;
  return { zoom, x: Math.min(most, Math.max(0, x)), y: Math.min(most, Math.max(0, y)) };
}

/** Closer or further away, while what is at a point of the frame stays there. */
export function zoomed({ zoom, x, y }: View, factor: number, at: Point = MIDDLE): View {
  const next = Math.min(CLOSEST, Math.max(1, zoom * factor));
  return within({ zoom: next, x: x + at.x / zoom - at.x / next, y: y + at.y / zoom - at.y / next });
}

/** The map moved by parts of the frame. */
export const panned = ({ zoom, x, y }: View, by: Point): View =>
  within({ zoom, x: x - by.x / zoom, y: y - by.y / zoom });

/** The view with a place in it: as it is when the place is seen already, else with the place in the middle. */
export function showing(view: View, { x, y }: Point): View {
  const { zoom } = view;
  const isSeen = x >= view.x && x <= view.x + 1 / zoom && y >= view.y && y <= view.y + 1 / zoom;
  return isSeen ? view : within({ zoom, x: x - 0.5 / zoom, y: y - 0.5 / zoom });
}

/** The place on the map in the middle of the frame. */
export const middleOf = ({ zoom, x, y }: View): Point => ({ x: x + 0.5 / zoom, y: y + 0.5 / zoom });
