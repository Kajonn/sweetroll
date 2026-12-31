import { createHash } from "node:crypto";
import sharp from "sharp";

// Turns an upload into an image that is safe to store and serve: the bytes
// decide the type, a scanner sees them first, and what is kept is encoded
// anew, which drops metadata and anything hidden after the picture.

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 4096;
const MAX_THUMBNAIL_BYTES = 64 * 1024;
const THUMBNAIL_SIZE = 256;

export type ImageMediaType = "image/png" | "image/jpeg" | "image/webp";
export type ImageScanner = (bytes: Buffer) => Promise<"clean" | "infected">;

export type SafeImage = {
  readonly mediaType: ImageMediaType;
  readonly bytes: Buffer;
  /** A small WebP copy. */
  readonly thumbnail: Buffer;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
};

export type ImageRefusal = {
  readonly ok: false;
  readonly code: "bad_request" | "too_large" | "unprocessable" | "temporarily_unavailable";
  readonly message: string;
};

const refusal = (code: ImageRefusal["code"], message: string): ImageRefusal => ({ ok: false, code, message });

const FORMATS = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" } as const;

function hasMagicOf(bytes: Buffer, type: ImageMediaType): boolean {
  if (type === "image/png") return bytes.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"));
  if (type === "image/jpeg") return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  return (
    bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP"
  );
}

export const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** Reads base64 exactly: other alphabets, missing padding and stray characters are refused. */
export function decodeBase64(value: string): { ok: true; bytes: Buffer } | ImageRefusal {
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > MAX_IMAGE_BYTES) return refusal("too_large", "Images must be at most 5 MiB.");
  if (bytes.length === 0 || bytes.toString("base64") !== value) {
    return refusal("bad_request", "The image must be sent as base64.");
  }
  return { ok: true, bytes };
}

export async function makeSafeImage(
  bytes: Buffer,
  mediaType: ImageMediaType,
  scan: ImageScanner,
): Promise<{ ok: true; image: SafeImage } | ImageRefusal> {
  if (bytes.length > MAX_IMAGE_BYTES) return refusal("too_large", "Images must be at most 5 MiB.");
  if (!hasMagicOf(bytes, mediaType)) {
    return refusal("unprocessable", "The file is not a PNG, JPEG or WebP image of the type it says it is.");
  }
  let verdict: "clean" | "infected";
  try {
    verdict = await scan(bytes);
  } catch {
    return refusal("temporarily_unavailable", "Images cannot be scanned right now. Try again later.");
  }
  if (verdict !== "clean") return refusal("unprocessable", "This image did not pass the safety scan.");

  try {
    const input = { limitInputPixels: MAX_IMAGE_DIMENSION ** 2, failOn: "warning" } as const;
    const decoder = sharp(bytes, { ...input, animated: false });
    const { format, width, height, pages = 1 } = await decoder.metadata();
    const fits = width > 0 && height > 0 && width <= MAX_IMAGE_DIMENSION && height <= MAX_IMAGE_DIMENSION;
    if (format !== FORMATS[mediaType] || !fits || pages !== 1) throw new Error("unsupported image");
    const { data, info } = await decoder
      .rotate()
      .toFormat(FORMATS[mediaType])
      .toBuffer({ resolveWithObject: true });
    const thumbnail = await sharp(data, input)
      .resize({ width: THUMBNAIL_SIZE, height: THUMBNAIL_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    if (data.length > MAX_IMAGE_BYTES || thumbnail.length > MAX_THUMBNAIL_BYTES) {
      return refusal("too_large", "The image is too large to store. Choose a simpler one.");
    }
    return {
      ok: true,
      image: {
        mediaType,
        bytes: data,
        thumbnail,
        width: info.width,
        height: info.height,
        sha256: sha256(data),
      },
    };
  } catch {
    return refusal("unprocessable", "The image is damaged, animated or larger than 4096 px on a side.");
  }
}
