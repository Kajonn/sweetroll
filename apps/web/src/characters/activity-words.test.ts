import { describe, expect, it } from "vitest";
import { PLAY, roll } from "../testing/sheet.tsx";
import type { ActivityEvent } from "./activity.ts";
import { sentence } from "./activity-words.ts";

const event = (kind: string, payload: object = {}, more: Partial<ActivityEvent> = {}): ActivityEvent => ({
  eventId: "a1",
  kind,
  characterRevision: 2,
  rollId: null,
  payload: payload as ActivityEvent["payload"],
  requestId: "r",
  occurredAt: "2026-06-02T12:00:00.000Z",
  ...more,
});
const say = (...of: Parameters<typeof event>) => sentence(event(...of), PLAY.view);

describe("the history in words", () => {
  it.each([
    ["character_created", {}, "Created"],
    ["character_field_set", { fieldId: "might" }, "Might changed"],
    ["character_field_set", { fieldId: "home" }, "Home changed"],
    ["character_resource_bumped", { resourceId: "health", direction: "down" }, "Health went down"],
    ["character_resource_adjusted", { resourceId: "health", delta: -3 }, "Health: \u22123"],
    ["character_resource_adjusted", { resourceId: "health", delta: 1200 }, "Health: +1,200"],
    ["character_resource_set", { resourceId: "health", current: 5 }, "Health set to 5"],
    ["character_resource_set", { resourceId: "health", max: 14 }, "Highest Health set to 14"],
    ["character_resource_set", { resourceId: "health", current: 5, max: 14 }, "Health set to 5 of 14"],
    ["character_roll_applied", { resourceId: "health", delta: -7 }, "A roll applied to Health: \u22127"],
    ["character_action_executed", { actionId: "camp" }, "Used Make camp"],
    ["entry_removed", { entryId: "e9", name: "Rope" }, "Rope removed"],
    // An event from before items had names in it.
    ["entry_added", {}, "An item added"],
    ["character_renamed", { name: "Rowan the Elder" }, "Renamed to Rowan the Elder"],
    ["something_new", {}, "Something changed"],
  ])("%s %o", (kind, payload, said) => {
    expect(say(kind, payload)).toBe(said);
  });

  it("names what the rules no longer have as a value", () => {
    expect(say("character_field_set", { fieldId: "gone" })).toBe("A value changed");
  });

  it("says what a roll came to", () => {
    const rolled = roll({ total: 7, output: "Might: 7", outcome: { id: "s", label: "Success" } as never });
    const more = { rollId: "r1", roll: rolled };
    expect(say("character_action_executed", { actionId: "test_might" }, more)).toBe(
      "Test Might: 7 · Success",
    );
    expect(say("character_roll_pushed", {}, more)).toBe("Test Might, pushed: 7 · Success");
    // In the list of all characters there is no sheet, so the names of then stand.
    const named = { action: "Strike", item: "Ash spear" };
    expect(sentence(event("character_action_executed", named, more))).toBe("Ash spear: Strike: 7 · Success");
    expect(sentence(event("character_action_executed", { action: "Make camp" }))).toBe("Used Make camp");
    // An event from before actions had names in it.
    expect(sentence(event("character_action_executed", {}, more))).toBe("Might: 7");
  });
});
