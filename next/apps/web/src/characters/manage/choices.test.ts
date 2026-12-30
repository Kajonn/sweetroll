import type { CompositionOptions, VersionChoice } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { choicesOf } from "./choices.ts";

const version = (versionId: string): VersionChoice => ({
  versionId,
  systemId: "s",
  semanticVersion: versionId,
  releaseNotes: "",
  createdAt: "2026-06-02T12:00:00.000Z",
});
const extension = (extensionId: string, at: string, upgrades: string[] = []) => ({
  extensionId,
  name: extensionId.toUpperCase(),
  version: version(at),
  upgrades: upgrades.map(version),
});
const options: CompositionOptions = {
  current: {
    systemVersion: version("1.0"),
    extensions: [extension("a", "a1", ["a2"]), extension("b", "b1")],
  },
  revertTo: { systemVersion: version("0.9"), extensions: [extension("a", "a1")] },
  systemUpgrades: [version("1.2"), version("1.1")],
  available: [extension("c", "c3")],
};

describe("the choices of other rules", () => {
  const choices = choicesOf(options, "Trail");

  it("changes one thing each, and leaves the rest as it is", () => {
    const said = choices.map(({ what, target }) => [
      what,
      target.systemVersionId,
      ...target.extensions.map(({ versionId }) => versionId),
    ]);
    expect(said).toEqual([
      ["version", "1.2", "a1", "b1"],
      ["version", "1.1", "a1", "b1"],
      ["upgrade", "1.0", "a2", "b1"],
      ["add", "1.0", "a1", "b1", "c3"],
      ["remove", "1.0", "b1"],
      ["remove", "1.0", "a1"],
      ["back", "0.9", "a1"],
    ]);
    expect(new Set(choices.map(({ key }) => key)).size).toBe(choices.length);
  });

  it("says what the rules before were", () => {
    expect(choices.at(-1)?.name).toBe("Trail 0.9 \u00b7 A a1");
  });
});
