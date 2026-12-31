import { setTimeout as wait } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Shown } from "../features/displays/shown.ts";
import { testHub } from "../testing/hub.ts";
import { openDisplayStream } from "./display-stream.ts";
import { createStreams, type Streams } from "./streams.ts";

const scene: Shown = {
  displayId: "d",
  campaignId: "c",
  sceneId: "s",
  revision: 1,
  imageRevision: 1,
  tokens: [],
};

describe("the stream of a display", () => {
  let streams: Streams;
  const reportError = vi.fn();
  afterEach(() => {
    streams.close();
    reportError.mockReset();
  });

  function start() {
    const { hub, tell, ...rest } = testHub();
    streams = createStreams({ hub, liveCredentials: async () => new Set(), reportError });
    const find = vi.fn(async (): Promise<Shown | undefined> => scene);
    return {
      ...rest,
      find,
      tell: (change: Partial<Parameters<typeof tell>[0]> = {}) => tell({ type: "scene", id: "s", ...change }),
      open: () => openDisplayStream(streams, scene, find, reportError),
    };
  }
  const waiting = (body: { read(): Buffer | null }) =>
    [...String(body.read() ?? "").matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(([, event, data]) =>
      event === "scene" ? (JSON.parse(data as string) as { sceneRevision: number }).sceneRevision : event,
    );

  it("starts with the scene and reads it again only when it or the display changed", async () => {
    const { open, find, tell } = start();
    const body = await open();
    expect(waiting(body)).toEqual([1]);
    tell({ id: "another" });
    tell({ type: "image", id: "s" });
    tell({ type: "display", id: "another" });
    await wait(0);
    expect(find).toHaveBeenCalledTimes(1);
    find.mockResolvedValue({ ...scene, revision: 2 });
    tell();
    await wait(0);
    expect(waiting(body)).toEqual([2]);
    // Nothing new to show.
    tell({ type: "display", id: "d" });
    await wait(0);
    expect(waiting(body)).toEqual([]);
  });

  it("reads once for all that changes during a read", async () => {
    const { open, find, tell } = start();
    const body = await open();
    let finish = (_shown: Shown) => {};
    find.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    find.mockResolvedValue({ ...scene, revision: 5 });
    for (let change = 0; change < 4; change += 1) tell();
    finish({ ...scene, revision: 2 });
    await wait(0);
    expect(find).toHaveBeenCalledTimes(3);
    expect(waiting(body)).toEqual([1, 5]);
  });

  it("gives a display that was behind only the latest", async () => {
    const { open, find, tell } = start();
    const body = await open();
    const label = "x".repeat(70_000);
    const large = { tokenId: "t", label, x: 0, y: 0, size: 1, imageFileId: null };
    for (const revision of [2, 3, 4, 5]) {
      find.mockResolvedValue({ ...scene, revision, tokens: revision === 2 ? [large] : [] });
      tell();
      await wait(0);
    }
    expect(waiting(body)).toEqual([1, 2]);
    await wait(5);
    expect(waiting(body)).toEqual([5]);
  });

  it("ends when the display lost its access, when nothing can be heard and when a read fails", async () => {
    const revoked = start();
    const body = await revoked.open();
    revoked.find.mockResolvedValue(undefined);
    revoked.tell({ type: "display", id: "d" });
    await wait(0);
    expect([waiting(body), streams.size]).toEqual([[1, "revoked"], 0]);
    streams.close();

    const lost = start();
    const other = await lost.open();
    lost.lose();
    expect([waiting(other), streams.size]).toEqual([[1], 0]);
    streams.close();

    const failing = start();
    await failing.open();
    failing.find.mockRejectedValue(new Error("no database"));
    failing.tell();
    await wait(0);
    expect(streams.size).toBe(0);
    expect(reportError).toHaveBeenCalledTimes(1);
    await expect(failing.open()).rejects.toThrow("no database");
    expect(streams.size).toBe(0);
  });

  it("sends nothing more after it ended, also what was still being read", async () => {
    const { open, find, tell, lose } = start();
    const body = await open();
    let finish = (_shown: Shown) => {};
    find.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    tell();
    lose();
    finish({ ...scene, revision: 2 });
    await wait(0);
    expect(waiting(body)).toEqual([1]);
    expect(body.errored).toBeNull();
  });
});
