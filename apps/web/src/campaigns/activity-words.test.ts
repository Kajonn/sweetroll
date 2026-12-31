import { describe, expect, it } from "vitest";
import { placeOf, sentence } from "./activity-words.ts";

describe("the activity of a campaign", () => {
  it("names the note that something happened to", () => {
    expect(sentence({ kind: "content_updated", noteTitle: "The bridge" })).toBe("Note “The bridge” changed");
    expect(sentence({ kind: "content_created", noteTitle: " " })).toBe("Note “Note without a title” written");
  });

  it("says something of a kind that it does not know", () => {
    expect(sentence({ kind: "moon_landed", noteTitle: null })).toBe("Something changed");
  });

  it("leads to what it is about, and players not to what is for GMs", () => {
    expect(placeOf({ kind: "content_created", sourceContentId: "n1" }, false)).toBe("notes/n1");
    expect(placeOf({ kind: "template_create", sourceContentId: null }, false)).toBe("items");
    expect(placeOf({ kind: "extension_added", sourceContentId: null }, true)).toBe("rules");
    expect(placeOf({ kind: "extension_added", sourceContentId: null }, false)).toBeUndefined();
  });
});
