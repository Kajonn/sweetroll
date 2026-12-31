import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeBase64, type ImageMediaType, makeSafeImage, MAX_IMAGE_BYTES, sha256 } from "./images.ts";

const clean = async () => "clean" as const;

const canvas = (width: number, height: number, background = "#4c79c9") =>
  sharp({ create: { width, height, channels: 3, background } });

async function refusalOf(bytes: Buffer, mediaType: ImageMediaType, scan = clean as () => Promise<"clean">) {
  const outcome = await makeSafeImage(bytes, mediaType, scan);
  return outcome.ok ? "accepted" : outcome.code;
}

describe("base64", () => {
  it("reads only exact base64", () => {
    expect(decodeBase64("aGk=")).toEqual({ ok: true, bytes: Buffer.from("hi") });
    for (const value of ["aGk", "aGk=\n", "a-_=", "data:image/png;base64,aGk=", "===="]) {
      expect(decodeBase64(value)).toMatchObject({ ok: false, code: "bad_request" });
    }
  });

  it("refuses more than 5 MiB", () => {
    const large = Buffer.alloc(MAX_IMAGE_BYTES + 1).toString("base64");
    expect(decodeBase64(large)).toMatchObject({ ok: false, code: "too_large" });
  });
});

describe("a safe image", () => {
  it("is encoded anew, without metadata, and turned upright, with a WebP thumbnail", async () => {
    // Orientation 6 means that the camera was held on its side.
    const photo = await canvas(600, 300)
      .withExif({ IFD0: { Copyright: "Secret author" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const outcome = await makeSafeImage(photo, "image/jpeg", clean);
    if (!outcome.ok) throw new Error(outcome.message);
    const { image } = outcome;
    expect(image).toMatchObject({ mediaType: "image/jpeg", width: 300, height: 600 });
    expect(image.sha256).toBe(sha256(image.bytes));
    const stored = await sharp(image.bytes).metadata();
    expect([stored.exif, stored.orientation]).toEqual([undefined, undefined]);
    expect(await sharp(image.thumbnail).metadata()).toMatchObject({
      format: "webp",
      width: 128,
      height: 256,
    });
  });

  it.each([
    ["image/png", "png"],
    ["image/webp", "webp"],
  ] as const)("keeps its type (%s) and does not enlarge the thumbnail", async (mediaType, format) => {
    const outcome = await makeSafeImage(await canvas(20, 10).toFormat(format).toBuffer(), mediaType, clean);
    if (!outcome.ok) throw new Error(outcome.message);
    expect((await sharp(outcome.image.bytes).metadata()).format).toBe(format);
    expect(await sharp(outcome.image.thumbnail).metadata()).toMatchObject({ width: 20, height: 10 });
  });

  it("refuses a file that is not what it says it is", async () => {
    const png = await canvas(8, 8).png().toBuffer();
    expect(await refusalOf(png, "image/jpeg")).toBe("unprocessable");
    expect(await refusalOf(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/png")).toBe(
      "unprocessable",
    );
    expect(await refusalOf(png.subarray(0, 40), "image/png")).toBe("unprocessable");
  });

  it("refuses an animation and more than 4096 px on a side", async () => {
    const frame = (color: string) => canvas(8, 8, color).png().toBuffer();
    const frames = await sharp([await frame("red"), await frame("blue")], { join: { animated: true } })
      .webp()
      .toBuffer();
    expect((await sharp(frames, { animated: true }).metadata()).pages).toBe(2);
    expect(await refusalOf(frames, "image/webp")).toBe("unprocessable");
    expect(await refusalOf(await canvas(4097, 2).png().toBuffer(), "image/png")).toBe("unprocessable");
    expect(await refusalOf(await canvas(4096, 2).png().toBuffer(), "image/png")).toBe("accepted");
  });

  it("depends on the scanner's verdict", async () => {
    const png = await canvas(8, 8).png().toBuffer();
    const infected = async () => "infected" as const;
    const broken = async () => {
      throw new Error("no scanner");
    };
    expect(await makeSafeImage(png, "image/png", infected)).toMatchObject({ code: "unprocessable" });
    expect(await makeSafeImage(png, "image/png", broken)).toMatchObject({ code: "temporarily_unavailable" });
  });
});
