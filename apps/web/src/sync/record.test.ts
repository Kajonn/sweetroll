import type { CharacterPlay } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { healthIn, hurt, playOf } from "../testing/fake-server.ts";
import {
  type CharacterRecord,
  EMPTY,
  isUntouched,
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
import type { SheetCommand } from "./commands.ts";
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

describe("a command after someone else changed the character", () => {
  /** A rope on the sheet, and what else its row shows. */
  const withRope = (revision: number, rope: object | undefined, health = 10) => {
    const play = structuredClone(playOf(revision, health));
    const entries = rope ? [{ entryId: "r", label: "Rope", quantity: 1, values: {}, ...rope }] : [];
    play.view.sheets[0]?.sections[0]?.elements.push({ kind: "slot", id: "gear", entries } as never);
    return play;
  };
  /** Whether the command overwrites nothing on the sheet as it is now. */
  const untouched = (command: SheetCommand, before: CharacterPlay, now: CharacterPlay) => {
    const ids = { id: "a", key: "key", queuedAt: 0 };
    const sent = withAttempt(withCommand(withRead(EMPTY, before, 1), command, ids), "a");
    const record = withRead(sent, now, 2);
    return isUntouched(record, record.queue[0] ?? expect.fail("It is still there."));
  };
  const values = { length: 10, worn: false };
  const rope = withRope(1, { values });

  it("goes on when only something else changed", () => {
    const burn: SheetCommand = { kind: "removeEntry", entryId: "r" };
    expect(untouched(hurt(-1), rope, withRope(2, { quantity: 4 }))).toBe(true);
    // The order of the values says nothing, and what the rules work out is nobody's change.
    const same = { values: { worn: false, length: 10 }, derived: [{ label: "Weight", value: 5 }] };
    expect(untouched(burn, rope, withRope(2, same, 3))).toBe(true);
    const add: SheetCommand = { kind: "addEntry", label: "Lamp", slotId: "gear" } as SheetCommand;
    expect(untouched(add, rope, withRope(2, undefined, 3))).toBe(true);
  });

  it("asks when it would overwrite what someone else did, or a roll is made on another sheet", () => {
    const burn: SheetCommand = { kind: "removeEntry", entryId: "r" };
    const roll: SheetCommand = { kind: "act", actionId: "climb" } as SheetCommand;
    expect(untouched(hurt(-1), rope, withRope(2, {}, 9))).toBe(false);
    expect(untouched(burn, rope, withRope(2, { values, quantity: 2 }))).toBe(false);
    expect(untouched(burn, rope, withRope(2, { values: { ...values, worn: true } }))).toBe(false);
    expect(untouched(burn, rope, withRope(2, undefined))).toBe(false);
    expect(untouched(roll, rope, withRope(2, { values }))).toBe(false);
  });

  it("asks when the server refuses it on a sheet that nobody changed", () => {
    expect(untouched(hurt(-1), rope, structuredClone(rope))).toBe(false);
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
