import { describe, expect, it } from "vitest";
import type { SheetCommand } from "../sync/commands.ts";
import { subjectOf } from "../sync/subject.ts";
import { PLAY } from "../testing/sheet.tsx";
import { wordsOf } from "./Review.tsx";

// What a person is asked about a refused change, over the sheet as it is now.

const asked = (command: SheetCommand) => {
  const subject = subjectOf(PLAY.view, command);
  if (subject === undefined) return undefined;
  const { did, anyway } = wordsOf(command, subject);
  return [did, anyway];
};
const health = { resourceId: "health" };

describe("a refused change in words", () => {
  it.each<[SheetCommand, string, string]>([
    [{ kind: "adjustResource", ...health, delta: -3 }, "You took 3 from Health.", "Take 3 from 3"],
    [{ kind: "bumpResource", ...health, direction: "up" }, "You added 1 to Health.", "Add 1 to 3"],
    [{ kind: "setResource", ...health, current: 8 }, "You set Health to 8.", "Set to 8"],
    [{ kind: "setResource", ...health, max: 15 }, "You set the maximum of Health to 15.", "Set to 15"],
    [
      { kind: "applyRoll", ...health, rollId: "r1", direction: "subtract", total: 7 },
      "You took 7 from Health.",
      "Take 7 from 3",
    ],
    [
      { kind: "setField", fieldId: "calling", value: "scout" },
      "You set Calling to Pathfinder of the high passes.",
      "Set to Pathfinder of the high passes",
    ],
    [{ kind: "removeEntry", entryId: "e2" }, "You removed “Lucky button”.", "Remove it"],
    [
      { kind: "push", rollId: "r1", actionId: "test_might" },
      "You chose “Test Might”. Nothing was rolled yet.",
      "Do it now",
    ],
  ])("%j", (command, did, anyway) => {
    expect(asked(command)).toEqual([did, anyway]);
  });

  it("has no name for what is gone", () => {
    expect(subjectOf(PLAY.view, { kind: "removeEntry", entryId: "gone" })).toBeUndefined();
  });
});
