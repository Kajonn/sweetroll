// What the server takes. A picture from a phone is often larger, so it is made
// smaller here, and one of another kind is turned into one that it takes.

const TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
type PictureType = (typeof TYPES)[number];
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_SIDE = 4096;
/** Sharp on any screen, and quick to send. */
const SMALLER_SIDE = 2048;
const QUALITY = 0.88;

export type Prepared = { readonly blob: Blob; readonly contentType: PictureType };

/** The size that a picture gets when it has to be made smaller, with the same proportions. */
export function fitted(width: number, height: number, side: number): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Undefined when the browser cannot read the file as a picture. */
export async function prepare(file: Blob): Promise<Prepared | undefined> {
  const picture = await createImageBitmap(file).catch(() => undefined);
  if (picture === undefined) return undefined;
  try {
    const contentType = TYPES.find((type) => type === file.type);
    const { width, height } = picture;
    if (contentType && file.size <= MAX_BYTES && Math.max(width, height) <= MAX_SIDE)
      return { blob: file, contentType };
    // Not every browser writes WebP; it gives a PNG then, which is large for a photo.
    const webp = await drawn(picture, "image/webp");
    if (webp?.type === "image/webp") return { blob: webp, contentType: "image/webp" };
    const jpeg = await drawn(picture, "image/jpeg");
    return jpeg && { blob: jpeg, contentType: "image/jpeg" };
  } finally {
    picture.close();
  }
}

async function drawn(picture: ImageBitmap, type: PictureType): Promise<Blob | undefined> {
  const { width, height } = fitted(picture.width, picture.height, SMALLER_SIDE);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const pen = canvas.getContext("2d");
  if (pen === null) return undefined;
  if (type === "image/jpeg") {
    // It has no transparent parts; without this they turn black.
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, width, height);
  }
  pen.drawImage(picture, 0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? undefined), type, QUALITY));
}

export function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
