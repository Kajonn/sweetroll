import type { FogStroke } from "@sweetroll/contracts";
import sharp, { type Sharp } from "sharp";
import { MAX_IMAGE_DIMENSION } from "../../platform/images.ts";
import { paintFog } from "./fog-paint.ts";

// The pictures that displays download, drawn when one asks for them and kept
// in memory up to a total size.

const MAP_SIZE = 2_560;
const TOKEN_SIZE = 1_024;

const input = { limitInputPixels: MAX_IMAGE_DIMENSION ** 2 } as const;

const toWebp = (picture: Sharp, size: number): Promise<Buffer> =>
  picture
    .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
    // More effort takes five times as long for a file of the same size.
    .webp({ quality: 80, effort: 0 })
    .toBuffer();

/** The fog is painted before the map is made smaller, so that nothing hidden bleeds into the open. */
export async function drawMap(bytes: Buffer, fog: readonly FogStroke[]): Promise<Buffer> {
  const { data, info } = await sharp(bytes, input)
    .toColourspace("srgb")
    .raw({ depth: "uchar" })
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  await paintFog({ data, width, height, channels }, fog);
  return toWebp(sharp(data, { ...input, raw: { width, height, channels } }), MAP_SIZE);
}

export const drawToken = (bytes: Buffer): Promise<Buffer> => toWebp(sharp(bytes, input), TOKEN_SIZE);

export type Pictures = {
  /**
   * The picture that is kept under this key, or a new one. `drawn` when it had
   * to be waited for, so that who may see it can be another by now.
   */
  get(
    key: string,
    draw: () => Promise<Buffer | undefined>,
  ): Promise<{ readonly bytes: Buffer; readonly drawn: boolean } | undefined>;
};

export function createPictures({ maxBytes = 64 * 1024 * 1024, atOnce = 2 } = {}): Pictures {
  /** The one that was asked for last is at the end. */
  const kept = new Map<string, Buffer>();
  const drawing = new Map<string, Promise<Buffer | undefined>>();
  const waiting: (() => void)[] = [];
  let busy = 0;
  let size = 0;

  function keep(key: string, bytes: Buffer): void {
    kept.set(key, bytes);
    size += bytes.length;
    for (const [oldest, { length }] of kept) {
      if (size <= maxBytes) return;
      kept.delete(oldest);
      size -= length;
    }
  }

  async function inTurn(key: string, draw: () => Promise<Buffer | undefined>): Promise<Buffer | undefined> {
    if (busy >= atOnce) await new Promise<void>((resolve) => waiting.push(resolve));
    else busy += 1;
    try {
      const bytes = await draw();
      if (bytes !== undefined) keep(key, bytes);
      return bytes;
    } finally {
      drawing.delete(key);
      const following = waiting.shift();
      if (following === undefined) busy -= 1;
      else following();
    }
  }

  return {
    async get(key, draw) {
      const ready = kept.get(key);
      if (ready !== undefined) {
        kept.delete(key);
        kept.set(key, ready);
        return { bytes: ready, drawn: false };
      }
      const drawn = drawing.get(key) ?? inTurn(key, draw);
      drawing.set(key, drawn);
      const bytes = await drawn;
      return bytes && { bytes, drawn: true };
    },
  };
}
