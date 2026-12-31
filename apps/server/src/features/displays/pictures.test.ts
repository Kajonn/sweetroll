import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createPictures, drawMap, drawToken } from "./pictures.ts";

const of = (size: number, fill = 1) => Buffer.alloc(size, fill);

/** Something to draw that waits until it is told to go on. */
function slow(bytes: Buffer | undefined) {
  let finish = () => {};
  let started = 0;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const draw = async () => {
    started += 1;
    await ready;
    return bytes;
  };
  return { draw, finish: () => finish(), started: () => started };
}

describe("the pictures that are kept", () => {
  it("draws one once for everyone who waits for it, and keeps it", async () => {
    const pictures = createPictures();
    const map = slow(of(10));
    const both = [pictures.get("map 1", map.draw), pictures.get("map 1", map.draw)];
    map.finish();
    expect(await Promise.all(both)).toEqual([
      { bytes: of(10), drawn: true },
      { bytes: of(10), drawn: true },
    ]);
    expect(await pictures.get("map 1", map.draw)).toEqual({ bytes: of(10), drawn: false });
    expect(map.started()).toBe(1);
  });

  it("draws only so many at once", async () => {
    const pictures = createPictures({ atOnce: 2 });
    const maps = [slow(of(1)), slow(of(2)), slow(of(3)), slow(of(4))];
    const all = maps.map(({ draw }, index) => pictures.get(`map ${index}`, draw));
    const started = () => maps.map((map) => map.started());
    expect(started()).toEqual([1, 1, 0, 0]);
    maps[1]?.finish();
    await all[1];
    await new Promise(setImmediate);
    expect(started()).toEqual([1, 1, 1, 0]);
    for (const { finish } of maps) finish();
    await Promise.all(all);
    expect(started()).toEqual([1, 1, 1, 1]);
  });

  it("lets go of what nobody asked for the longest when there is no room", async () => {
    const pictures = createPictures({ maxBytes: 100 });
    const put = (key: string, size: number) => pictures.get(key, async () => of(size));
    await put("a", 40);
    await put("b", 40);
    await put("a", 40);
    await put("c", 40);
    expect((await put("a", 40))?.drawn).toBe(false);
    expect((await put("c", 40))?.drawn).toBe(false);
    expect((await put("b", 40))?.drawn).toBe(true);
    // Larger than all the room: it is sent, and not kept.
    expect((await put("large", 101))?.bytes).toHaveLength(101);
    expect((await put("large", 101))?.drawn).toBe(true);
  });

  it("tries again after there was nothing, or a failure", async () => {
    const pictures = createPictures({ atOnce: 1 });
    expect(await pictures.get("a", async () => undefined)).toBeUndefined();
    await expect(
      pictures.get("a", async () => {
        throw new Error("no such file");
      }),
    ).rejects.toThrow("no such file");
    expect(await pictures.get("a", async () => of(3))).toEqual({ bytes: of(3), drawn: true });
  });
});

describe("drawing", () => {
  const plain = (width: number, height: number, channels: 3 | 4 = 3) =>
    sharp({ create: { width, height, channels, background: { r: 255, g: 255, b: 255, alpha: 0 } } })
      .png()
      .toBuffer();

  it("makes large pictures smaller, and small ones no larger", async () => {
    const sizeOf = async (bytes: Buffer) => {
      const { format, width, height } = await sharp(bytes).metadata();
      return [format, width, height];
    };
    expect(await sizeOf(await drawMap(await plain(3_000, 1_500), []))).toEqual(["webp", 2_560, 1_280]);
    expect(await sizeOf(await drawMap(await plain(40, 30), []))).toEqual(["webp", 40, 30]);
    expect(await sizeOf(await drawToken(await plain(600, 1_200)))).toEqual(["webp", 512, 1_024]);
  });

  it("leaves no trace of what is hidden, also where the map is made smaller", async () => {
    // Bright red everywhere; only the right half is revealed, which is blue.
    const [width, height] = [4_000, 1_000];
    const half = await sharp({ create: { width: width / 2, height, channels: 3, background: "#0000ff" } })
      .png()
      .toBuffer();
    const map = await sharp({ create: { width, height, channels: 3, background: "#ff0000" } })
      .composite([{ input: half, left: width / 2, top: 0 }])
      .png()
      .toBuffer();
    const drawn = await drawMap(map, [
      { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 2 }] },
      { mode: "conceal", runs: [{ x: -999.5, y: 0.5, r: 1_000 }] },
    ]);
    const { data, info } = await sharp(drawn).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let reddest = 0;
    for (let at = 0; at < data.length; at += info.channels) reddest = Math.max(reddest, data[at] as number);
    expect(reddest).toBeLessThan(40);
    const middle = (Math.floor(info.height / 2) * info.width + Math.floor(info.width * 0.75)) * 3;
    expect(data[middle + 2]).toBeGreaterThan(200);
  });

  it("draws gray and transparent maps", async () => {
    const everything = [{ mode: "reveal" as const, runs: [{ x: 0.5, y: 0.5, r: 1 }] }];
    const gray = await sharp(await plain(20, 20))
      .toColourspace("b-w")
      .png()
      .toBuffer();
    const { channels } = await sharp(await drawMap(gray, everything)).stats();
    expect(channels.slice(0, 3).map(({ min }) => min)).toEqual([255, 255, 255]);
    expect((await sharp(await drawMap(await plain(20, 20, 4), everything)).stats()).isOpaque).toBe(false);
    expect((await sharp(await drawMap(await plain(20, 20, 4), [])).stats()).isOpaque).toBe(true);
  });
});
