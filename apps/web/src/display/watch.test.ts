import type { ShownScene } from "@sweetroll/contracts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Display, eventsOf, watchDisplay } from "./watch.ts";

const sceneOf = (
  sceneId: string,
  imageRevision: number,
  tokens: Partial<ShownScene["tokens"][number]>[] = [],
) =>
  ({
    sceneId,
    sceneRevision: imageRevision,
    imageRevision,
    imageUrl: `/displays/d/scenes/${sceneId}/image?rev=${imageRevision}`,
    tokens: tokens.map((token) => ({
      tokenId: "t",
      label: "Rowan",
      x: 0.5,
      y: 0.5,
      size: 0.1,
      imageUrl: null,
      ...token,
    })),
  }) as ShownScene;

/** A server with one stream at a time. */
function fakeServer() {
  const asked: { path: string; headers: unknown; credentials: unknown; cache: unknown }[] = [];
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const server = {
    asked,
    status: 200,
    /** Holds the pictures back until it is resolved. */
    gate: Promise.resolve() as Promise<void>,
    pictures: 200,
    say: (event: string, data: unknown = {}) =>
      stream?.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    hangUp: () => stream?.close(),
    streams: () => asked.filter(({ path }) => path.endsWith("/events")).length,
    fetch: (async (path: string, { headers, credentials, cache, signal }: RequestInit) => {
      asked.push({ path, headers, credentials, cache });
      if (!path.endsWith("/events")) {
        await server.gate;
        return new Response("picture", { status: server.pictures });
      }
      if (server.status === 0) throw new TypeError("No network");
      if (server.status !== 200) return new Response("", { status: server.status });
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
          signal?.addEventListener("abort", () => {
            try {
              controller.error(signal.reason);
            } catch {}
          });
        },
      });
      return new Response(body);
    }) as unknown as typeof fetch,
  };
  return server;
}

let server: ReturnType<typeof fakeServer>;
let display: Display;
const addresses = new Set<string>();

function start() {
  display = watchDisplay({
    credential: { displayId: "d", secret: "s3cret" },
    fetch: server.fetch,
    decode: async () => {},
    random: () => 0,
  });
}
const status = (wanted: string) =>
  vi.waitFor(() => expect(display.get().status).toBe(wanted), { interval: 2, timeout: 3_000 });
const shown = () => {
  const state = display.get();
  return state.status === "scene" ? state : undefined;
};

beforeEach(() => {
  server = fakeServer();
  let made = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
    made += 1;
    addresses.add(`blob:${made}`);
    return `blob:${made}`;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((address) => void addresses.delete(address));
});
afterEach(() => {
  display?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  addresses.clear();
});

it("shows what a GM shows, from one scene to the next, and nothing of the one before", async () => {
  start();
  expect(display.get().status).toBe("connecting");
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  server.say("nothing");
  await status("nothing");
  server.say("scene", sceneOf("mill", 1));
  await status("scene");
  expect(shown()?.map).toBe("blob:1");
  const was: string[] = [];
  display.subscribe(() => was.push(display.get().status));
  server.say("scene", sceneOf("cave", 1));
  await vi.waitFor(() => expect(shown()?.scene.sceneId).toBe("cave"));
  expect(was).toEqual(["connecting", "scene"]);
  expect([...addresses]).toEqual(["blob:2"]);
  server.say("nothing");
  await status("nothing");
  await vi.waitFor(() => expect(addresses.size).toBe(0));
  // Only its own secret says who it is.
  for (const { headers, credentials, cache } of server.asked) {
    expect(headers).toEqual({ "X-Display-Secret": "s3cret" });
    expect([credentials, cache]).toEqual(["omit", "no-store"]);
  }
});

it("moves tokens with the map that they stand on, and loads each picture once", async () => {
  start();
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  const imageUrl = "/displays/d/scenes/mill/tokens/t/image?file=f";
  server.say("scene", sceneOf("mill", 1, [{ imageUrl }]));
  await vi.waitFor(() => expect(shown()?.faces.get(imageUrl)).toBeDefined());
  let pass = () => {};
  server.gate = new Promise((resolve) => (pass = resolve));
  server.say("scene", sceneOf("mill", 2, [{ imageUrl, x: 0.9 }]));
  await vi.waitFor(() => expect(server.asked.at(-1)?.path).toContain("rev=2"));
  expect(shown()?.scene.tokens[0]?.x).toBe(0.5);
  pass();
  await vi.waitFor(() => expect(shown()?.scene.tokens[0]?.x).toBe(0.9));
  // The same map again: only the token is somewhere else.
  server.say("scene", sceneOf("mill", 2, [{ imageUrl, x: 0.1 }]));
  await vi.waitFor(() => expect(shown()?.scene.tokens[0]?.x).toBe(0.1));
  expect(server.asked.map(({ path }) => path.replace(/.*\//, ""))).toEqual([
    "events",
    "image?rev=1",
    "image?file=f",
    "image?rev=2",
  ]);
  expect(addresses.size).toBe(2);
});

it("goes dark when the stream ends, and comes back by itself", async () => {
  start();
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  server.say("scene", sceneOf("mill", 1));
  await status("scene");
  server.hangUp();
  await status("lost");
  await vi.waitFor(() => expect(addresses.size).toBe(0));
  await vi.waitFor(() => expect(server.streams()).toBe(2), { timeout: 3_000 });
  server.say("scene", sceneOf("mill", 1));
  await status("scene");
});

it("waits longer after every failure, and not at all when someone asks", async () => {
  vi.useFakeTimers();
  server.status = 0;
  start();
  await vi.advanceTimersByTimeAsync(0);
  expect([display.get().status, server.streams()]).toEqual(["lost", 1]);
  await vi.advanceTimersByTimeAsync(499);
  expect(server.streams()).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(server.streams()).toBe(2);
  await vi.advanceTimersByTimeAsync(999);
  expect(server.streams()).toBe(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(server.streams()).toBe(3);
  await vi.advanceTimersByTimeAsync(120_000);
  // Every 15 seconds at the least now.
  expect(server.streams()).toBeLessThan(14);
  server.status = 200;
  const before = server.streams();
  display.wake();
  display.wake();
  expect(server.streams()).toBe(before + 1);
});

it("takes silence for a lost connection", async () => {
  vi.useFakeTimers();
  start();
  await vi.advanceTimersByTimeAsync(0);
  server.say("nothing");
  await vi.advanceTimersByTimeAsync(44_000);
  expect(display.get().status).toBe("nothing");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(display.get().status).toBe("lost");
});

it("goes dark when the map cannot be loaded", async () => {
  start();
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  server.say("scene", sceneOf("mill", 1));
  await status("scene");
  server.pictures = 503;
  server.say("scene", sceneOf("mill", 2));
  await status("lost");
});

it("is over when a GM disconnects it, and asks no more", async () => {
  start();
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  server.say("revoked");
  await status("over");
  display.wake();
  display.sleep();
  expect([display.get().status, server.streams()]).toEqual(["over", 1]);
  display.stop();
  server.status = 404;
  start();
  await status("over");
});

it("forgets everything while nobody can see it", async () => {
  start();
  await vi.waitFor(() => expect(server.streams()).toBe(1));
  server.say("scene", sceneOf("mill", 1));
  await status("scene");
  display.sleep();
  expect(display.get().status).toBe("lost");
  await vi.waitFor(() => expect(addresses.size).toBe(0));
  display.wake();
  await vi.waitFor(() => expect(server.streams()).toBe(2));
});

it("reads events that come in pieces", async () => {
  const pieces = [
    "event: scene\nda",
    'ta: {"name":"M',
    "\u00fc",
    'hle"}\n',
    "\n:\n\nevent: nothing\ndata: {}\n\nevent: cut",
  ];
  const bytes = new TextEncoder().encode(pieces.join(""));
  // Also in the middle of a letter.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += 7) controller.enqueue(bytes.slice(at, at + 7));
      controller.close();
    },
  });
  const heard = [];
  for await (const event of eventsOf(body)) heard.push(event);
  expect(heard).toEqual([
    { event: "scene", data: '{"name":"Mühle"}' },
    { event: "nothing", data: "{}" },
  ]);
});
