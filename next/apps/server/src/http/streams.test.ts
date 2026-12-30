import { setTimeout as wait } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChangeHub, Listener } from "../kernel/change-hub.ts";
import type { Announcement, Topic } from "../kernel/changes.ts";
import { type Hearing, openChangeStream } from "./change-stream.ts";
import { createStreams, type StreamOptions, type Streams } from "./streams.ts";

/** A hub that passes on what the test tells it to. */
function testHub() {
  const listeners = new Map<Listener, readonly Topic[]>();
  const hub: ChangeHub = {
    listen(topics, listener) {
      listeners.set(listener, topics);
      return () => listeners.delete(listener);
    },
    close: async () => {},
  };
  return {
    hub,
    topics: () => [...listeners.values()].flat(),
    tell(change: Pick<Announcement, "id"> & Partial<Announcement>) {
      const full: Announcement = { topic: "campaign:c", type: "content", to: "everyone", ...change };
      for (const [listener, topics] of listeners) if (topics.includes(full.topic)) listener.hear(full);
    },
    lose() {
      for (const listener of [...listeners.keys()]) listener.lost();
    },
  };
}

const holder = { key: "user:one", limit: 2, credentialId: "session" };
const anyone: Hearing = { userId: "one", gm: false, topics: ["campaign:c"], wants: () => true };

describe("event streams", () => {
  let streams: Streams;
  const reportError = vi.fn();

  function start(more: Partial<StreamOptions> = {}) {
    const { hub, ...rest } = testHub();
    streams = createStreams({ hub, liveCredentials: async (ids) => new Set(ids), reportError, ...more });
    const open = (find: () => Promise<Hearing | undefined> = async () => anyone, who = holder) =>
      openChangeStream(streams, who, "campaign:c", find, reportError);
    return { ...rest, open };
  }

  /** What waits for the client, by event and ID. */
  const waiting = (body: { read(): Buffer | null }) =>
    [...String(body.read() ?? "").matchAll(/event: (\w+)\ndata: (.*)\n\n/g)].map(([, event, data]) =>
      event === "change" ? (JSON.parse(data as string) as { id: string }).id : event,
    );

  afterEach(() => {
    streams.close();
    reportError.mockReset();
  });

  it("says ready first, and then what changed", async () => {
    const { open, tell } = start();
    const body = await open();
    tell({ id: "1", revision: 3 });

    expect(String(body.read())).toBe(
      'event: ready\ndata: {}\n\nevent: change\ndata: {"type":"content","id":"1","revision":3}\n\n',
    );
  });

  it("passes on only what the person may hear and what belongs there", async () => {
    const { open, tell } = start();
    const body = await open(async () => ({ ...anyone, wants: ({ type }) => type !== "scene" }));
    tell({ id: "for GMs", to: { gms: true, people: [] } });
    tell({ id: "for another", to: { gms: true, people: ["two"] } });
    tell({ id: "for them", to: { gms: false, people: ["two", "one"] } });
    tell({ id: "elsewhere", topic: "campaign:d" });
    tell({ id: "unwanted", type: "scene" });

    expect(waiting(body)).toEqual(["ready", "for them"]);
  });

  it("holds back what comes before it is clear who listens", async () => {
    const { open, tell } = start();
    let answer: (hearing: Hearing | undefined) => void = () => {};
    const opening = open(() => new Promise((resolve) => (answer = resolve)));
    tell({ id: "too early" });
    answer(anyone);
    const body = await opening;

    expect(waiting(body)).toEqual(["ready"]);
  });

  it("reads again who listens when access changed while it was read", async () => {
    const { open, tell } = start();
    const find = vi.fn(async () => {
      if (find.mock.calls.length > 1) return undefined;
      tell({ id: "campaign", access: true });
      return anyone;
    });

    await expect(open(find)).rejects.toMatchObject({ code: "not_found" });
    expect(streams.size).toBe(0);
  });

  it("ends when the person lost access or has another role", async () => {
    for (const next of [undefined, { ...anyone, gm: true }]) {
      const { open, tell } = start();
      const find = vi.fn(async (): Promise<Hearing | undefined> => anyone);
      const body = await open(find);
      find.mockResolvedValue(next);
      tell({ id: "campaign", access: true });
      tell({ id: "secret" });
      await wait(0);

      expect(waiting(body)).toEqual(["ready"]);
      expect(streams.size).toBe(0);
    }
  });

  it("goes on when access changed for someone else, and says ready if it held something back", async () => {
    const { open, tell } = start();
    const body = await open();
    tell({ id: "first", access: true });
    await wait(0);
    tell({ id: "second", access: true });
    tell({ id: "meanwhile" });
    await wait(0);

    expect(waiting(body)).toEqual(["ready", "first", "ready"]);
  });

  it("listens to other topics when what it follows moved", async () => {
    const { open, tell, topics } = start();
    const find = vi.fn(async () => anyone);
    const body = await open(find);
    find.mockResolvedValue({ ...anyone, topics: ["campaign:c", "campaign:d"] });
    tell({ id: "moved", access: true });
    await wait(0);
    tell({ id: "there", topic: "campaign:d" });

    expect(topics()).toEqual(["campaign:c", "campaign:d"]);
    expect(waiting(body)).toEqual(["ready", "moved", "there"]);
  });

  it("leaves out what a slow client cannot take, and says ready when it has caught up", async () => {
    const { open, tell } = start();
    const body = await open();
    const long = "x".repeat(1_000);
    for (let index = 0; index < 200; index += 1) tell({ id: `${index}:${long}` });
    const taken = waiting(body);
    await wait(5);
    tell({ id: "after" });

    expect(taken.length).toBeLessThan(80);
    expect(waiting(body)).toEqual(["ready", "after"]);
  });

  it("cuts off a client that does not read at all", async () => {
    const { open, tell } = start({ beatMs: 10, patienceMs: 30 });
    const body = await open();
    for (let index = 0; index < 200; index += 1) tell({ id: "x".repeat(1_000) });

    await vi.waitFor(() => expect(body.destroyed).toBe(true));
    expect(streams.size).toBe(0);
  });

  it("gives signs of life", async () => {
    const { open } = start({ beatMs: 10 });
    const body = await open();
    await wait(35);

    expect(String(body.read())).toMatch(/^event: ready\ndata: \{\}\n\n(:\n\n)+$/);
  });

  it("has room for a few streams of a person, and for a limited number in all", async () => {
    const { open } = start({ total: 3 });
    const first = await open();
    await open();
    await expect(open()).rejects.toMatchObject({ code: "rate_limited" });
    await open(undefined, { ...holder, key: "user:two" });
    await expect(open(undefined, { ...holder, key: "user:three" })).rejects.toMatchObject({
      code: "temporarily_unavailable",
    });

    first.destroy();
    await vi.waitFor(() => expect(streams.size).toBe(2));
    await open();
  });

  it("ends the streams of a sign-in that ended", async () => {
    const live = new Set(["session", "other"]);
    const { open } = start({ liveCredentials: async () => live });
    await open();
    await open(undefined, { ...holder, key: "user:two", credentialId: "other" });
    live.delete("session");
    await streams.sweep();

    expect(streams.size).toBe(1);
  });

  it("ends every stream when changes can no longer be heard", async () => {
    const { open, lose } = start();
    const body = await open();
    lose();

    expect(streams.size).toBe(0);
    expect(waiting(body)).toEqual(["ready"]);
    await vi.waitFor(() => expect(body.readableEnded).toBe(true));
  });

  it("is unavailable while nothing can be heard", async () => {
    const { open } = start({ hub: { listen: () => undefined, close: async () => {} } });

    await expect(open()).rejects.toMatchObject({ code: "temporarily_unavailable" });
    expect(streams.size).toBe(0);
  });
});
