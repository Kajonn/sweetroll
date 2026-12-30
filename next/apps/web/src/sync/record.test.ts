import { describe, expect, it } from "vitest";
import { healthIn, hurt, playOf } from "../testing/fake-server.ts";
import {
  type CharacterRecord,
  EMPTY,
  knownRevision,
  next,
  shown,
  withAnswer,
  withAttempt,
  withCommand,
  withRead,
  withRefusal,
  withRetry,
} from "./record.ts";
import { syncState } from "./status.ts";

const queued = (record: CharacterRecord, id: string, delta = -1) =>
  withCommand(record, hurt(delta), { id, key: `key-${id}`, queuedAt: 0 });
const read = (revision: number, health: number, at = 1, record = EMPTY) =>
  withRead(record, playOf(revision, health), at);

describe("the record of a character", () => {
  it("does not go back to an older answer", () => {
    const now = read(5, 8, 10);
    expect(withRead(now, playOf(4, 9), 20)).toBe(now);
    expect(withRead(now, playOf(5, 9), 9)).toBe(now);
    expect(healthIn(withRead(now, playOf(5, 7), 11).play)).toBe(7);
  });

  it("shows a change until an answer contains it, and not twice", () => {
    let record = queued(queued(read(1, 10), "a", -2), "b", -3);
    expect(healthIn(shown(record))).toBe(5);
    record = withAnswer(record, "a", 2);
    expect(healthIn(shown(record))).toBe(5);
    expect(next(record)?.id).toBe("b");
    record = withAnswer(record, "b", 3);
    // An answer from between the two commands covers only the first.
    record = withRead(record, playOf(2, 8), 2);
    expect(record.queue.map(({ id }) => id)).toEqual(["b"]);
    expect(healthIn(shown(record))).toBe(5);
    record = withRead(record, playOf(3, 5), 3);
    expect(record.queue).toEqual([]);
    expect(healthIn(shown(record))).toBe(5);
  });

  it("does not keep a command whose effect it has read already", () => {
    const record = withRead(queued(read(1, 10), "a"), playOf(2, 9), 2);
    expect(withAnswer(record, "a", 2).queue).toEqual([]);
  });

  it("sends a command each time with the revision and key of the first time", () => {
    const sent = withAttempt(queued(read(1, 10), "a"), "a");
    expect(next(sent)).toMatchObject({ expectedRevision: 1, key: "key-a" });
    const again = withAttempt(withRead(sent, playOf(2, 9), 2), "a");
    expect(next(again)).toMatchObject({ expectedRevision: 1, key: "key-a" });
    const retried = withAttempt(withRetry(again, "a", "new"), "a");
    expect(next(retried)).toMatchObject({ expectedRevision: 2, key: "new" });
    expect(withAttempt(queued(EMPTY, "a"), "a").queue[0]?.expectedRevision).toBeUndefined();
  });

  it("builds the next command on the answer to the one before", () => {
    const record = withAnswer(queued(queued(read(1, 10), "a"), "b"), "a", 7);
    expect(knownRevision(record)).toBe(7);
    expect(next(withAttempt(record, "b"))).toMatchObject({ id: "b", expectedRevision: 7 });
  });

  it("lets nothing pass a refused command", () => {
    const record = withRefusal(queued(queued(read(1, 10), "a", -2), "b", -3), "a", {
      reason: "changed",
      message: "",
    });
    expect(next(record)).toBeUndefined();
    expect(healthIn(shown(record))).toBe(7);
  });
});

describe("the status line", () => {
  const good = { gone: false, storage: "ok", signIn: "ok", sending: "no" } as const;
  const loaded = read(1, 10);
  const waiting = queued(loaded, "a");
  const refused = (reason: "changed" | "rejected") => withRefusal(waiting, "a", { reason, message: "" });

  it.each([
    ["loading", { record: EMPTY }],
    ["saved", { record: loaded }],
    ["saved", { record: withAnswer(waiting, "a", 2) }],
    ["pending", { record: waiting }],
    ["saving", { record: waiting, sending: "now" }],
    ["confirming", { record: waiting, sending: "unknown" }],
    ["review", { record: refused("changed"), signIn: "expired" }],
    ["correction", { record: refused("rejected") }],
    ["signIn", { record: waiting, signIn: "expired" }],
    ["signIn", { record: EMPTY, signIn: "expired" }],
    ["onlineOnly", { record: loaded, storage: "none" }],
    ["storage", { record: waiting, storage: "failed", signIn: "expired", sending: "unknown" }],
    ["storage", { record: refused("changed"), storage: "failed" }],
    ["gone", { record: loaded, gone: true, storage: "failed" }],
  ] as const)("says %s", (state, condition) => {
    expect(syncState({ ...good, ...condition })).toBe(state);
  });
});
