import { randomUUID } from "node:crypto";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import { expect } from "vitest";
import { emberTrailDocument } from "./fixtures/ember-trail/document.ts";
import { publishNext, publishSystem, type Revision } from "./publish.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * Changing the rules of a standalone character through public API v1: a later
 * version of its system, or one extension at a time, and back to the rules it
 * had before the last change.
 */
type Composition = { systemVersionId: string; extensions: Array<{ extensionId: string; versionId: string }> };
type Choice = { versionId: string; systemId: string; semanticVersion: string };
type Options = {
  current: {
    systemVersion: Choice;
    extensions: Array<{ extensionId: string; name: string; version: Choice; upgrades: Choice[] }>;
  };
  revertTo: Options["current"] | null;
  systemUpgrades: Choice[];
  available: Array<{ extensionId: string; version: Choice }>;
};
type Check = {
  revision: number;
  direction: string;
  change: { kind: string };
  report: {
    ok: boolean;
    blockers: Array<{ code: string }>;
    addedFields: string[];
    droppedFields: string[];
    changedEntries: Array<{ entryId: string; updatedFields: string[]; keptFields: string[] }>;
  };
};
type Created = Revision & { characterId: string };
type Sheet = Revision & {
  systemVersionId: string;
  extensions: Composition["extensions"];
  values: Record<string, unknown>;
  entries: Array<{ entryId: string; values: Record<string, unknown> }>;
};

const scopes = ["systems:read", "systems:write", "characters:read", "characters:write"] as const;

function rulesOf(ada: ScenarioActor, characterId: string) {
  const path = `/characters/${characterId}` as const;
  return {
    path,
    options: () => ada.json<Options>(`GET ${path}/composition-options`),
    check: (target: Composition) => ada.json<Check>(`POST ${path}/composition-check`, { target }),
    refuse: (target: Composition, checked: number, changed: number, revision: number) =>
      Promise.all([
        ada.status(`POST ${path}/composition-check`, checked, { target }),
        ada.status(`POST ${path}/composition`, changed, {
          target,
          expectedRevision: revision,
          idempotencyKey: randomUUID(),
        }),
      ]),
    change: (target: Composition, expectedRevision: number) =>
      ada.command<Created>(`POST ${path}/composition`, { target, expectedRevision }),
    sheet: () => ada.json<Sheet>(`GET ${path}`),
  };
}

scenario(
  "character rules: upgrade to a later version and go back",
  async ({ actor, phase }) => {
    const ada = await actor("ada", scopes);
    const document = derivedTemplateDocument();
    const { systemId, versionId: v1 } = await publishSystem(ada, document);
    const hero = await ada.command<Created>(
      "POST /characters",
      { name: "Iona", systemVersionId: v1, entityDefinitionId: "character", initialValues: { ability: 15 } },
      201,
    );
    const { path, options, check, refuse, change, sheet } = rulesOf(ada, hero.characterId);
    const at = (systemVersionId: string): Composition => ({ systemVersionId, extensions: [] });
    const [kept, plain] = [randomUUID(), randomUUID()];
    let { revision } = await ada.command<Revision>(`POST ${path}/entries`, {
      entryId: kept,
      slotId: "inventory",
      templateId: "sword",
      values: { damage_bonus: 4 },
      expectedRevision: 1,
    });
    ({ revision } = await ada.command<Revision>(`POST ${path}/entries`, {
      entryId: plain,
      slotId: "inventory",
      templateId: "sword",
      expectedRevision: revision,
    }));
    expect(await options()).toEqual({
      current: {
        systemVersion: expect.objectContaining({ versionId: v1, systemId, semanticVersion: "1.0.0" }),
        extensions: [],
      },
      revertTo: null,
      systemUpgrades: [],
      available: [],
    });

    await phase("A new version adds a field and a better sword");
    document.entities[0]!.fields.push({
      kind: "integer",
      id: "luck",
      label: "Luck",
      default: 3,
      required: false,
      min: 0,
      max: 6,
      step: 1,
    });
    const bonus = document.templates[0]!.fields[0]!;
    if (bonus.kind !== "integer") throw new Error("Expected the sword's damage bonus");
    bonus.default = 2;
    const v2 = await publishNext(ada, systemId, document, "1.1.0");
    expect((await options()).systemUpgrades.map((choice) => choice.versionId)).toEqual([v2]);
    const before = await sheet();
    const upgrade = await check(at(v2));
    expect(upgrade).toMatchObject({
      revision,
      direction: "upgrade",
      change: { kind: "system_upgrade" },
      report: { ok: true, blockers: [], addedFields: ["luck"], droppedFields: [] },
    });
    // A value that the player changed stays; one that was the default follows the new default.
    expect(upgrade.report.changedEntries.find((entry) => entry.entryId === kept)).toMatchObject({
      updatedFields: [],
      keptFields: ["damage_bonus"],
    });
    expect(upgrade.report.changedEntries.find((entry) => entry.entryId === plain)).toMatchObject({
      updatedFields: ["damage_bonus"],
      keptFields: [],
    });
    expect(await sheet()).toEqual(before);

    await phase("Upgrade");
    await ada.status(`POST ${path}/composition`, 409, {
      target: at(v2),
      expectedRevision: revision - 1,
      idempotencyKey: randomUUID(),
    });
    const changing = { target: at(v2), expectedRevision: revision, idempotencyKey: randomUUID() };
    const upgraded = await ada.json<Created>(`POST ${path}/composition`, changing);
    expect(upgraded).toEqual({ characterId: hero.characterId, revision: revision + 1 });
    expect(await ada.json(`POST ${path}/composition`, changing)).toEqual(upgraded);
    ({ revision } = upgraded);
    const moved = await sheet();
    expect(moved).toMatchObject({ systemVersionId: v2, values: { ability: 15, luck: 3 } });
    expect(moved.entries.map((entry) => [entry.entryId, entry.values.damage_bonus]).sort()).toEqual(
      [
        [kept, 4],
        [plain, 2],
      ].sort(),
    );
    await refuse(at(v2), 422, 422, revision);

    await phase("Go back");
    expect((await options()).revertTo).toMatchObject({ systemVersion: { versionId: v1 }, extensions: [] });
    expect(await check(at(v1))).toMatchObject({
      direction: "revert",
      change: { kind: "revert" },
      report: { ok: true, droppedFields: ["luck"] },
    });
    ({ revision } = await change(at(v1), revision));
    expect(await sheet()).toMatchObject({ systemVersionId: v1, values: before.values });
    expect((await options()).revertTo).toBeNull();
    await refuse(at(randomUUID()), 404, 409, revision);

    await phase("A breaking version that touches the character is blocked");
    document.entities[0]!.fields = document.entities[0]!.fields.filter((field) => field.id !== "ancestry");
    document.sheets[0]!.sections[0]!.elements = document.sheets[0]!.sections[0]!.elements.filter(
      (element) => element.id !== "ancestry_element",
    );
    const v3 = await publishNext(ada, systemId, document, "2.0.0", true);
    const blocked = await check(at(v3));
    expect(blocked.report.ok).toBe(false);
    expect(blocked.report.blockers.map((blocker) => blocker.code)).toContain("breaking_change");
    await ada.status(`POST ${path}/composition`, 409, {
      target: at(v3),
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    const events = (await ada.json<{ events: Array<{ kind: string }> }>(`GET ${path}/activity`)).events.map(
      (event) => event.kind,
    );
    expect(events.slice(0, 2)).toEqual(["system_version_reverted", "system_version_upgraded"]);
  },
  { usesFixture: false },
);

/** An item of an extension; its formula reads the hero's Might. */
const embers = (name: string, heat: number) => ({
  schemaVersion: "2.0",
  metadata: { name, description: "Burning gear for the trail.", language: "en" },
  expressions: [
    {
      id: "brand_burn",
      context: "roll",
      resultType: "number",
      source: "dice(1, 6) + fields.might + item.heat",
      fallback: 0,
    },
  ],
  templates: [
    {
      kind: "item",
      id: "brand",
      label: "Ember brand",
      fields: [
        {
          kind: "integer",
          id: "heat",
          label: "Heat",
          default: heat,
          min: 0,
          max: 5,
          step: 1,
          required: false,
        },
      ],
      grantedActions: [
        {
          kind: "roll",
          id: "burn",
          label: "Burn",
          expressionId: "brand_burn",
          inputs: [],
          outputTemplate: "Burn: {total}",
        },
      ],
    },
  ],
});

async function publishExtension(ada: ScenarioActor, systemId: string, baseVersionId: string, name: string) {
  const {
    extension: { extensionId },
  } = await ada.command<{ extension: { extensionId: string } }>(
    `POST /systems/${systemId}/extensions`,
    { baseVersionId, name },
    201,
  );
  const publish = async (heat: number, semanticVersion: string) => {
    const { draft } = await ada.json<{ draft: Revision }>(`GET /extensions/${extensionId}`);
    const saved = await ada.json<{ draft: Revision }>(`PUT /extensions/${extensionId}/draft`, {
      document: embers(name, heat),
      expectedRevision: draft.revision,
    });
    return (
      await ada.command<{ versionId: string }>(
        `POST /extensions/${extensionId}/publish`,
        { expectedRevision: saved.draft.revision, semanticVersion },
        201,
      )
    ).versionId;
  };
  return { extensionId, versionId: await publish(1, "1.0.0"), publish };
}

scenario(
  "character rules: add, upgrade and remove an extension",
  async ({ actor, phase }) => {
    const ada = await actor("ada", scopes);
    const { systemId, versionId: base } = await publishSystem(ada, structuredClone(emberTrailDocument));
    const embersPack = await publishExtension(ada, systemId, base, "Embers");
    const ashPack = await publishExtension(ada, systemId, base, "Ash");
    const hero = await ada.command<Created>(
      "POST /characters",
      { name: "Cinder", systemVersionId: base, entityDefinitionId: "hero", initialValues: { might: 2 } },
      201,
    );
    const { path, options, check, refuse, change, sheet } = rulesOf(ada, hero.characterId);
    const withPacks = (...extensions: Composition["extensions"]): Composition => ({
      systemVersionId: base,
      extensions,
    });
    const first = { extensionId: embersPack.extensionId, versionId: embersPack.versionId };
    const ash = { extensionId: ashPack.extensionId, versionId: ashPack.versionId };

    await phase("Add");
    expect((await options()).available.map((choice) => choice.extensionId).sort()).toEqual(
      [first.extensionId, ash.extensionId].sort(),
    );
    await refuse(withPacks(first, ash), 400, 400, 1);
    await refuse(withPacks({ ...first, versionId: ash.versionId }), 404, 409, 1);
    expect(await check(withPacks(first))).toMatchObject({
      change: { kind: "extension_add" },
      report: { ok: true },
    });
    let { revision } = await change(withPacks(first), 1);
    expect(await sheet()).toMatchObject({ extensions: [first] });
    const brandId = randomUUID();
    const templates = await ada.json<{ templates: Array<{ id: string; source?: { extensionId?: string } }> }>(
      `GET ${path}/templates`,
    );
    expect(templates.templates.find((template) => template.id === "brand")).toMatchObject({
      source: { kind: "system", templateId: "brand", extensionId: first.extensionId },
    });
    ({ revision } = await ada.command<Revision>(`POST ${path}/entries`, {
      entryId: brandId,
      slotId: "gear",
      templateId: "brand",
      extensionId: first.extensionId,
      expectedRevision: revision,
    }));
    const burn = await ada.command<Revision & { roll: { total: number; dice: Array<{ value: number }> } }>(
      `POST ${path}/actions/burn`,
      { entryId: brandId, expectedRevision: revision },
    );
    expect(burn.roll.total).toBe(burn.roll.dice[0]!.value + 3);

    await phase("Upgrade");
    const second = { ...first, versionId: await embersPack.publish(2, "1.1.0") };
    expect((await options()).current.extensions).toMatchObject([
      {
        extensionId: first.extensionId,
        name: "Embers",
        version: { versionId: first.versionId },
        upgrades: [{ versionId: second.versionId }],
      },
    ]);
    ({ revision } = await change(withPacks(second), revision));
    expect((await sheet()).entries[0]!.values.heat).toBe(2);

    await phase("Remove, once nothing uses it");
    expect(await check(withPacks())).toMatchObject({
      change: { kind: "extension_remove" },
      report: { ok: false, blockers: [{ code: "breaking_change" }] },
    });
    await ada.status(`POST ${path}/composition`, 409, {
      target: withPacks(),
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    ({ revision } = await ada.command<Revision>(`DELETE ${path}/entries/${brandId}`, {
      expectedRevision: revision,
    }));
    ({ revision } = await change(withPacks(), revision));
    expect(await sheet()).toMatchObject({ extensions: [] });
    // The way back is to the rules before this change, not before the first one.
    expect((await options()).revertTo).toMatchObject({
      extensions: [{ extensionId: first.extensionId, version: { versionId: second.versionId } }],
    });
    await ada.status(`DELETE /systems/${first.extensionId}`, 409);
    const events = (await ada.json<{ events: Array<{ kind: string }> }>(`GET ${path}/activity`)).events.map(
      (event) => event.kind,
    );
    expect(events.filter((kind) => kind.startsWith("extension_"))).toEqual([
      "extension_removed",
      "extension_upgraded",
      "extension_added",
    ]);
  },
  { usesFixture: false },
);
