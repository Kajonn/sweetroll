import { setImmediate } from "node:timers/promises";
import type { FogStroke } from "@sweetroll/contracts";
import type { Dab } from "../scenes/fog.ts";

// Paints everything that lies in the fog black, in the pixels of a map. The
// last dab that covers the middle of a pixel decides, so the dabs are taken
// from the last to the first and a pixel that is decided is not touched again.

export type Pixels = {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
  /** Three, or four with an alpha channel. */
  readonly channels: number;
};

/** The server answers other requests between two bands. */
const ROWS_IN_BAND = 64;

type Reaching = Dab & { readonly reveals: boolean };

export async function paintFog(pixels: Pixels, fog: readonly FogStroke[]): Promise<void> {
  const { height } = pixels;
  const dabs: Reaching[] = fog
    .flatMap(({ mode, runs }) => runs.map((dab) => ({ ...dab, reveals: mode === "reveal" })))
    .reverse();
  for (let from = 0; from < height; from += ROWS_IN_BAND) {
    const to = Math.min(from + ROWS_IN_BAND, height);
    const reaching = dabs.filter(({ y, r }) => y + r >= from / height && y - r <= to / height);
    paintRows(pixels, from, to, reaching);
    await setImmediate();
  }
}

function paintRows(
  { data, width, height, channels }: Pixels,
  from: number,
  to: number,
  dabs: readonly Reaching[],
): void {
  const black = Buffer.from([0, 0, 0, 255].slice(0, channels));
  /** For every pixel of a row the first one from there on that is undecided. */
  const next = new Uint16Array(width + 1);
  const open = new Uint8Array(width + 1);

  function undecidedFrom(start: number): number {
    let pixel = start;
    while (next[pixel] !== pixel) {
      const step = next[pixel] as number;
      next[pixel] = next[step] as number;
      pixel = step;
    }
    return pixel;
  }

  for (let row = from; row < to; row += 1) {
    for (let pixel = 0; pixel <= width; pixel += 1) next[pixel] = pixel;
    open.fill(0);
    let undecided = width;
    for (const { x, y, r, reveals } of dabs) {
      const dy = (row + 0.5) / height - y;
      const left = r * r - dy * dy;
      if (left < 0) continue;
      const half = Math.sqrt(left);
      const first = Math.max(0, Math.ceil((x - half) * width - 0.5));
      const last = Math.min(width - 1, Math.floor((x + half) * width - 0.5));
      if (first > last) continue;
      for (let pixel = undecidedFrom(first); pixel <= last; pixel = undecidedFrom(pixel + 1)) {
        next[pixel] = pixel + 1;
        if (reveals) open[pixel] = 1;
        undecided -= 1;
      }
      if (undecided === 0) break;
    }
    const start = row * width;
    for (let pixel = open.indexOf(0); pixel < width; ) {
      let end = open.indexOf(1, pixel);
      if (end === -1) end = width;
      data.fill(black, (start + pixel) * channels, (start + end) * channels);
      pixel = open.indexOf(0, end);
    }
  }
}
