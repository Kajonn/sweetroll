import { describe, expect, it } from "vitest";

import { derivedTemplateDocument } from "../package/fixtures/campaign-derived.ts";
import type { CharacterEntryV1 } from "../package/schema/index.ts";
import { compileRuntimePackage, createRuntime, initialize } from "./runtime-test-helpers.ts";
import type { RuntimeIntent, RuntimeStateV1 } from "./runtime.ts";

const SWORD = "aaaaaaaa-1111-4111-8111-111111111111";
const ROPE = "bbbbbbbb-2222-4222-8222-222222222222";
const image = {
  fileId: "cccccccc-3333-4333-8333-333333333333",
  description: "A longsword",
  contentType: "image/png" as const,
  width: 48,
  height: 32,
  sizeBytes: 100,
  checksum: "a".repeat(64),
};

/** A character that can carry swords and personal items, and a way to edit it. */
async function carrier() {
  const document = derivedTemplateDocument();
  document.slots[0]!.maxEntries = 2;
  document.slots.push({ id: "satchel", label: "Satchel", accepts: ["item"], maxEntries: 1 });
  document.templates[0]!.image = image;
  const packageValue = compileRuntimePackage(document);
  const runtime = createRuntime(packageValue);
  const scope = { versionId: packageValue.versionId, entityId: "character" };
  return {
    state: (await initialize(runtime, packageValue)).state,
    edit: (state: RuntimeStateV1, intent: RuntimeIntent) => runtime.resolve({ ...scope, state, intent }),
    async edited(state: RuntimeStateV1, intent: RuntimeIntent) {
      const result = await runtime.resolve({ ...scope, state, intent });
      if (!result.ok) throw new Error(result.error.message);
      return result.value;
    },
  };
}

const sword = (values: Record<string, unknown> = {}): CharacterEntryV1 => ({
  entryId: SWORD,
  slotId: "inventory",
  templateId: "sword",
  values,
});
const rope: CharacterEntryV1 = {
  entryId: ROPE,
  slotId: "satchel",
  templateId: null,
  values: { name: "Rope" },
};

describe("entry edits", () => {
  it("adds an item with its template's defaults and picture", async () => {
    const { state, edited } = await carrier();
    const added = await edited(state, { kind: "addEntry", entry: sword() });
    expect(added.changedDefinitionIds).toEqual(["inventory"]);
    expect(added.state.entries[SWORD]).toMatchObject({ values: { damage_bonus: 1 }, image });
    const own = await edited(state, { kind: "addEntry", entry: sword({ damage_bonus: 3 }) });
    expect(own.state.entries[SWORD]?.values).toMatchObject({ damage_bonus: 3 });
  });

  it("changes, moves and removes an item", async () => {
    const { state, edited } = await carrier();
    const carrying = (await edited(state, { kind: "addEntry", entry: sword() })).state;
    const sharper = await edited(carrying, {
      kind: "updateEntry",
      entryId: SWORD,
      values: { damage_bonus: 4 },
    });
    expect(sharper.changedDefinitionIds).toEqual(["inventory"]);
    expect(sharper.state.entries[SWORD]?.values).toMatchObject({ damage_bonus: 4 });
    const moved = await edited(sharper.state, { kind: "updateEntry", entryId: SWORD, slotId: "satchel" });
    expect(moved.changedDefinitionIds).toEqual(["inventory", "satchel"]);
    expect(moved.state.entries[SWORD]).toMatchObject({ slotId: "satchel", values: { damage_bonus: 4 } });
    const removed = await edited(moved.state, { kind: "removeEntry", entryId: SWORD });
    expect(removed).toMatchObject({ changedDefinitionIds: ["satchel"], state: { entries: {} } });
  });

  it("reports no change for an update that changes nothing", async () => {
    const { state, edited } = await carrier();
    const carrying = (await edited(state, { kind: "addEntry", entry: sword() })).state;
    const same = await edited(carrying, {
      kind: "updateEntry",
      entryId: SWORD,
      slotId: "inventory",
      values: { damage_bonus: 1 },
    });
    expect(same.changedDefinitionIds).toEqual([]);
    expect(same.state).toEqual(carrying);
  });

  it("refuses an entry that is not there, or is there already", async () => {
    const { state, edit, edited } = await carrier();
    const carrying = (await edited(state, { kind: "addEntry", entry: rope })).state;
    const code = "invalid_reference";
    expect(await edit(carrying, { kind: "addEntry", entry: rope })).toMatchObject({ error: { code } });
    expect(await edit(carrying, { kind: "removeEntry", entryId: SWORD })).toMatchObject({ error: { code } });
    expect(await edit(carrying, { kind: "updateEntry", entryId: "constructor", values: {} })).toMatchObject({
      error: { code },
    });
  });

  it.each<[string, CharacterEntryV1]>([
    ["an unknown slot", { ...sword(), slotId: "backpack" }],
    ["an unknown template", { ...sword(), templateId: "axe" }],
    ["a template of an extension that is not in use", { ...sword(), extensionId: ROPE }],
    ["an unknown value", sword({ sharpness: 1 })],
    ["a value outside its range", sword({ damage_bonus: 1000 })],
    ["a personal entry without a name", { ...rope, entryId: SWORD, slotId: "inventory", values: {} }],
    ["a quantity below one", { ...sword(), quantity: 0 }],
    ["a slot that is full", { ...sword(), slotId: "satchel" }],
  ])("refuses %s", async (_name, entry) => {
    const { state, edit, edited } = await carrier();
    const carrying = (await edited(state, { kind: "addEntry", entry: rope })).state;
    expect(await edit(carrying, { kind: "addEntry", entry })).toMatchObject({
      ok: false,
      error: { code: "bad_request" },
    });
  });
});
