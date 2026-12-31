import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor, type SortKind } from "./cursors.ts";

const KINDS: SortKind[] = ["text", "time", "uuid"];
const LAST = ["Äventyr", "2026-12-30T10:00:00.123456Z", "3f0d2a4e-1f1c-4d55-9a57-0f7f9f1f2b3c"];
const of = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("list cursors", () => {
  it("reads what it wrote", () => {
    expect(decodeCursor(encodeCursor(LAST) as string, KINDS)).toEqual(LAST);
    expect(encodeCursor(null)).toBeNull();
    expect(decodeCursor(undefined, KINDS)).toBeUndefined();
  });

  it.each([
    ["text that is no cursor", "next"],
    ["something else than a list", of({ last: LAST })],
    ["too few values", of(LAST.slice(1))],
    ["a number", of([1, ...LAST.slice(1)])],
    ["text that PostgreSQL cannot store", of(["a\0b", ...LAST.slice(1)])],
    ["a day that does not exist", of([LAST[0], "2026-13-40T10:00:00.000000Z", LAST[2]])],
    ["an ID that is none", of([LAST[0], LAST[1], "1' OR true"])],
  ])("refuses %s", (_what, cursor) => {
    expect(() => decodeCursor(cursor, KINDS)).toThrow("The cursor is not one that this list gave.");
  });
});
