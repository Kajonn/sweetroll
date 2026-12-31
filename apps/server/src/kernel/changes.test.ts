import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type Announcement, anyOf, GMS, isIn, messagesOf } from "./changes.ts";

const player = randomUUID();
const other = randomUUID();
const change = (to: Announcement["to"], more: Partial<Announcement> = {}): Announcement => ({
  topic: "campaign:one",
  type: "content",
  id: "note",
  to,
  ...more,
});

describe("audiences", () => {
  it("takes in who is in one of them", () => {
    expect(anyOf(GMS, "everyone")).toBe("everyone");
    expect(anyOf(GMS, { gms: false, people: [player] }, { gms: false, people: [player, other] })).toEqual({
      gms: true,
      people: [player, other],
    });
    expect(anyOf()).toEqual({ gms: false, people: [] });
  });

  it.each([
    ["everyone", true, true, true],
    [GMS, true, false, false],
    [{ gms: false, people: [player] }, false, true, false],
    [{ gms: true, people: [player] }, true, true, false],
  ] as const)("knows who is in %j", (audience, gm, named, someone) => {
    expect(isIn(audience, { userId: other, gm: true })).toBe(gm);
    expect(isIn(audience, { userId: player, gm: false })).toBe(named);
    expect(isIn(audience, { userId: other, gm: false })).toBe(someone);
  });
});

describe("messagesOf", () => {
  it("sends the same announcement once, and none that nobody hears", () => {
    const sent = messagesOf([
      change("everyone"),
      change({ gms: false, people: [] }),
      change("everyone"),
      change(GMS, { revision: 2 }),
    ]);

    expect(sent.map((message) => JSON.parse(message))).toEqual([
      change("everyone"),
      change(GMS, { revision: 2 }),
    ]);
  });

  it("splits an audience that does not fit in one notification", () => {
    const people = Array.from({ length: 400 }, () => randomUUID());

    const sent = messagesOf([
      change(
        { gms: true, people },
        { topic: `campaign:${randomUUID()}`, id: randomUUID(), revision: 123_456 },
      ),
    ]);

    expect(sent.length).toBeGreaterThan(1);
    for (const message of sent) expect(Buffer.byteLength(message)).toBeLessThan(8_000);
    const named = sent.flatMap((message) => (JSON.parse(message) as { to: { people: string[] } }).to.people);
    expect(named).toEqual(people);
  });
});
