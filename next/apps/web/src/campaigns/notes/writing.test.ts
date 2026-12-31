import type { Content } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { changeOf, isChanged, stepsOf, tagsOf, writingOf } from "./writing.ts";

const NOTE: Content = {
  contentId: "n1",
  campaignId: "g1",
  creatorId: "sanna",
  title: "The bridge",
  body: "It is out.",
  tags: ["north", "river"],
  audience: "gm_only",
  status: "active",
  revision: 3,
  accessRevision: 1,
  createdAt: "2026-06-02T12:00:00.000Z",
  updatedAt: "2026-06-02T12:00:00.000Z",
  deletedAt: null,
  grantedUserIds: [],
};

describe("what someone writes on a note", () => {
  const { text } = writingOf(NOTE);

  it("reads tags from one line, each once", () => {
    expect(tagsOf(" north,river ,, north , old road ")).toEqual(["north", "river", "old road"]);
    expect(tagsOf("  ")).toEqual([]);
  });

  it("sends only what is different", () => {
    expect(changeOf(NOTE, text)).toEqual({ content: undefined, readers: undefined });
    expect(changeOf(NOTE, { ...text, body: "It holds.", tags: "north,  river" })).toEqual({
      content: { body: "It holds." },
      readers: undefined,
    });
  });

  it("names the readers only when it is for selected players", () => {
    const readers = ["noor", "mika"];
    expect(changeOf(NOTE, { ...text, readers }).readers).toBeUndefined();
    const chosen = { ...text, readers, audience: "selected_players" as const };
    expect(changeOf(NOTE, chosen)).toEqual({
      content: { audience: "selected_players" },
      readers: ["mika", "noor"],
    });
    const shared: Content = { ...NOTE, audience: "selected_players", grantedUserIds: ["mika", "noor"] };
    expect(changeOf(shared, chosen)).toEqual({ content: undefined, readers: undefined });
  });

  it("shows no text to anyone in between who is not to read it", () => {
    const shared: Content = { ...NOTE, audience: "selected_players", grantedUserIds: ["mika", "noor"] };
    const chosen = { ...text, audience: "selected_players" as const, body: "It holds." };
    const content = { body: "It holds." };
    expect(stepsOf(shared, { ...chosen, readers: ["mika"] })).toEqual([{ readers: ["mika"] }, { content }]);
    expect(stepsOf(shared, { ...chosen, readers: ["mika", "noor", "sam"] })).toEqual([
      { content },
      { readers: ["mika", "noor", "sam"] },
    ]);
    expect(stepsOf(shared, { ...chosen, readers: ["sam"] })).toEqual([
      { readers: [] },
      { content },
      { readers: ["sam"] },
    ]);
    // Whoever was named before does not read it once it is for selected players.
    const before: Content = { ...shared, audience: "gm_only" };
    expect(stepsOf(before, { ...chosen, readers: ["sam"] })).toEqual([
      { readers: ["sam"] },
      { content: { ...content, audience: "selected_players" } },
    ]);
    expect(stepsOf(shared, { ...chosen, body: shared.body, readers: ["sam"] })).toEqual([
      { readers: ["sam"] },
    ]);
  });

  it("knows a new note that nobody wrote on yet", () => {
    const empty = writingOf(null);
    expect(isChanged(empty)).toBe(false);
    expect(isChanged({ ...empty, text: { ...empty.text, audience: "all_players" } })).toBe(false);
    expect(isChanged({ ...empty, text: { ...empty.text, body: "It" } })).toBe(true);
    expect(isChanged(writingOf(NOTE))).toBe(false);
  });
});
