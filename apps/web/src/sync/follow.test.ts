import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Following, follow } from "./follow.ts";

class Stream extends EventTarget {
  closed = false;
  close() {
    this.closed = true;
  }
  send(type: string, data?: object) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }
}

let streams: Stream[];
let following: Following;
const onBehind = vi.fn();
const onChange = vi.fn();
let visibility: DocumentVisibilityState;
const show = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
};
const last = () => streams.at(-1) as Stream;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  streams = [];
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  following = follow({
    url: "/events",
    onBehind,
    onChange,
    random: () => 1,
    connect: () => {
      const stream = new Stream();
      streams.push(stream);
      return stream as unknown as EventSource;
    },
  });
});
afterEach(() => {
  following.stop();
  vi.useRealTimers();
});

it("reads when the stream is ready, and then only hears of changes", () => {
  expect(onBehind).not.toHaveBeenCalled();
  last().send("ready", {});
  expect(onBehind).toHaveBeenCalledOnce();
  last().send("change", { type: "character", id: "c1", revision: 2 });
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ type: "character", id: "c1", revision: 2 });
  vi.advanceTimersByTime(3_600_000);
  expect(onBehind).toHaveBeenCalledOnce();
  expect(streams).toHaveLength(1);
});

it("does not wait long for a slow stream, and reads every minute without one", () => {
  vi.advanceTimersByTime(1_000);
  expect(onBehind).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(120_000);
  expect(onBehind).toHaveBeenCalledTimes(3);
});

it("comes back after a loss, later each time, and reads what it missed", () => {
  last().send("ready", {});
  last().send("error");
  expect(streams[0]?.closed).toBe(true);
  vi.advanceTimersByTime(2_999);
  expect(streams).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(streams).toHaveLength(2);
  last().send("error");
  vi.advanceTimersByTime(5_999);
  expect(streams).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(streams).toHaveLength(3);
  const before = onBehind.mock.calls.length;
  last().send("ready", {});
  expect(onBehind).toHaveBeenCalledTimes(before + 1);
});

it("reads once when the stream is refused, which tells why", () => {
  last().send("error");
  expect(onBehind).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(3_000);
  last().send("error");
  expect(onBehind).toHaveBeenCalledTimes(1);

  // The same after it worked for a while, as when someone loses their access.
  vi.advanceTimersByTime(6_000);
  last().send("ready", {});
  last().send("error");
  expect(onBehind).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(3_000);
  last().send("error");
  expect(onBehind).toHaveBeenCalledTimes(3);
});

it("tries again at once when the network is back, and leaves a good stream alone", () => {
  last().send("error");
  following.wake();
  expect(streams).toHaveLength(2);
  last().send("ready", {});
  following.wake();
  expect(streams).toHaveLength(2);
});

it("gives the connection back when nobody looks for a while", () => {
  last().send("ready", {});
  show("hidden");
  vi.advanceTimersByTime(29_000);
  show("visible");
  vi.advanceTimersByTime(60_000);
  expect(last().closed).toBe(false);
  show("hidden");
  vi.advanceTimersByTime(30_000);
  expect(last().closed).toBe(true);
  vi.advanceTimersByTime(600_000);
  expect(onBehind).toHaveBeenCalledOnce();
  show("visible");
  expect(streams).toHaveLength(2);
});
