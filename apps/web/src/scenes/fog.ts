import type { Scene } from "@sweetroll/contracts";

// The fog of a scene: strokes of round dabs that reveal or conceal. All of it
// starts concealed, and the last dab that covers a point decides. Places and
// radii are parts of the map's width and height, as on the server.

export type FogStroke = Scene["fog"][number];
export type Dab = FogStroke["runs"][number];
export type Point = { readonly x: number; readonly y: number };

/** The server takes so many in one change. */
export const MOST_DABS = 512;

/** One dab that covers the whole map from its middle. */
export const WHOLE_MAP: Dab = { x: 0.5, y: 0.5, r: 1 };

/** A place on the map, no finer than anyone can see. */
export const placeOn = ({ x, y }: Point): Point => ({ x: part(x), y: part(y) });
const part = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 10_000) / 10_000;

/** A stroke that goes on to a point, with dabs so close that no gap is between them. */
export function strokeTo(dabs: readonly Dab[], to: Point, most: number): readonly Dab[] {
  const last = dabs.at(-1);
  if (last === undefined) return dabs;
  const steps = Math.floor(Math.hypot(to.x - last.x, to.y - last.y) / (last.r / 2));
  const added: Dab[] = [];
  for (let step = 1; step <= steps && dabs.length + added.length < most; step += 1) {
    const way = step / steps;
    const point = placeOn({ x: last.x + (to.x - last.x) * way, y: last.y + (to.y - last.y) * way });
    added.push({ ...point, r: last.r });
  }
  return added.length === 0 ? dabs : [...dabs, ...added];
}

/** Whether what stands at a point stands in the open. */
export function isRevealed(fog: readonly FogStroke[], { x, y }: Point): boolean {
  const last = fog.findLast(({ runs }) =>
    runs.some((dab) => (x - dab.x) ** 2 + (y - dab.y) ** 2 <= dab.r ** 2),
  );
  return last?.mode === "reveal";
}

const isWhole = ({ runs }: FogStroke) =>
  runs.some((dab) =>
    [0, 1].every((x) => [0, 1].every((y) => (x - dab.x) ** 2 + (y - dab.y) ** 2 <= dab.r ** 2)),
  );

/** The fog after one more stroke. What was drawn under one that covers everything makes no difference any more. */
export const withStroke = (fog: readonly FogStroke[], stroke: FogStroke): FogStroke[] =>
  isWhole(stroke) ? [stroke] : [...fog, stroke];

/** Draws the fog with the text color of the canvas. */
export function drawFog(canvas: HTMLCanvasElement, fog: readonly FogStroke[]): void {
  const pen = penOf(canvas);
  if (pen === null) return;
  pen.fillRect(0, 0, 1, 1);
  for (const { mode, runs } of fog) {
    pen.globalCompositeOperation = mode === "reveal" ? "destination-out" : "source-over";
    pen.fill(areaOf(runs));
  }
}

/** Draws what is painted and not yet revealed or concealed. */
export function drawPainted(canvas: HTMLCanvasElement, strokes: readonly (readonly Dab[])[]): void {
  const pen = penOf(canvas);
  if (pen === null) return;
  for (const dabs of strokes) pen.fill(areaOf(dabs));
}

/** An empty canvas whose width and height are 1, as in the places of a scene. */
function penOf(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const pen = canvas.getContext("2d");
  if (pen === null) return null;
  pen.setTransform(canvas.width, 0, 0, canvas.height, 0, 0);
  pen.globalCompositeOperation = "source-over";
  pen.clearRect(0, 0, 1, 1);
  pen.fillStyle = getComputedStyle(canvas).color;
  return pen;
}

function areaOf(dabs: readonly Dab[]): Path2D {
  const area = new Path2D();
  for (const { x, y, r } of dabs) {
    area.moveTo(x + r, y);
    area.arc(x, y, r, 0, 2 * Math.PI);
  }
  return area;
}
