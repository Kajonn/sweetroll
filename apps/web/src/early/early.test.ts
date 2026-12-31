import { afterEach, expect, it, vi } from "vitest";
import { dropEarly, type Early, takeAnswer, takeStream } from "./early.ts";

class FakeStream extends EventTarget {
  readonly CLOSED = 2;
  readyState = 1;
  close = vi.fn(() => {
    this.readyState = 2;
  });
}

function asked(): { early: Early; stream: FakeStream; address: string } {
  const stream = new FakeStream();
  const address = "/api/v1/characters/1/events";
  const early: Early = { answers: new Map(), streams: new Map() };
  early.answers.set("/api/v1/session", Promise.resolve(new Response("{}")));
  early.streams.set(new URL(address, location.href).href, {
    source: stream as unknown as EventSource,
    heard: [new MessageEvent("ready", { data: "{}" }), new MessageEvent("change", { data: "1" })],
  });
  window.early = early;
  return { early, stream, address };
}

afterEach(dropEarly);

it("gives each answer once", () => {
  asked();
  expect(takeAnswer("/api/v1/session")).toBeInstanceOf(Promise);
  expect(takeAnswer("/api/v1/session")).toBeUndefined();
  expect(takeAnswer("/api/v1/other")).toBeUndefined();
});

it("repeats what a stream said, in order, to whoever takes it", async () => {
  const { stream, address } = asked();
  const heard: string[] = [];
  const taken = takeStream(address);
  expect(taken).toBe(stream);
  taken?.addEventListener("ready", () => heard.push("ready"));
  taken?.addEventListener("change", (event) => heard.push((event as MessageEvent).data));
  await Promise.resolve();
  expect(heard).toEqual(["ready", "1"]);
  expect(takeStream(address)).toBeUndefined();
});

it("says nothing more once the stream was closed", async () => {
  const { stream, address } = asked();
  const heard = vi.fn();
  const taken = takeStream(address);
  taken?.addEventListener("ready", heard);
  stream.close();
  await Promise.resolve();
  expect(heard).not.toHaveBeenCalled();
});

it("closes what nobody took", () => {
  const { stream, address } = asked();
  dropEarly();
  expect(stream.close).toHaveBeenCalled();
  expect(takeStream(address)).toBeUndefined();
  expect(takeAnswer("/api/v1/session")).toBeUndefined();
});
