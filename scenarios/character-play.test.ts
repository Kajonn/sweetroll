import { randomUUID } from "node:crypto";
import { derivedTemplateDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import { expect } from "vitest";
import { publishSystem, type Revision } from "./publish.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * Playing a standalone character through public API v1: items and what they
 * grant, card decks, reference tables, pushed rolls and applying a roll.
 */
type Entry = {
  entryId: string;
  slotId: string;
  templateId: string | null;
  values: Record<string, unknown>;
  quantity?: number;
  source?: object;
};
type Sheet = Revision & { characterId: string; values: Record<string, unknown>; entries: Entry[] };
type Roll = {
  rollId: string | null;
  actionId: string;
  total: number;
  output: string;
  audience: string;
  dice: Array<{ id: string; groupId?: string; value: number }>;
  push?: { rollId: string; rootRollId: string; parentRollId: string | null; attempt: number };
  breakdown: { cards?: { drawn: Array<{ id: string }>; remaining: number } };
};
type Result = Revision & {
  characterId: string;
  roll: Roll | null;
  nominal: { actionId: string; entryId: string; output: string } | null;
};
type Activity = {
  events: Array<{ kind: string; rollId: string | null; roll?: Roll; payload: Record<string, unknown> }>;
};

/** The d20 rules with an inventory of swords and the deck of Ember Road. */
function swordsAndOmens() {
  const document = derivedTemplateDocument();
  document.metadata.name = "Swords and Omens";
  document.slots.push({ id: "satchel", label: "Satchel", accepts: ["item"], maxEntries: 2 });
  document.sheets[0]!.sections[0]!.elements.push({ kind: "slot", id: "satchel_element", slotId: "satchel" });
  document.referenceData = structuredClone(emberRoadDocument.referenceData);
  document.decks = structuredClone(emberRoadDocument.decks!);
  document.actions.push(
    ...structuredClone(
      emberRoadDocument.actions.filter((action) => action.kind === "draw" || action.kind === "shuffle"),
    ),
  );
  document.sheets[0]!.sections.at(-1)!.elements.push(
    { kind: "action", id: "read_omens_element", actionId: "read_omens" },
    { kind: "action", id: "gather_omens_element", actionId: "gather_omens" },
  );
  return document;
}

async function sheetOf(
  actor: (
    name: "ada",
    scopes: readonly ("systems:write" | "characters:read" | "characters:write")[],
  ) => Promise<ScenarioActor>,
  initialValues = {},
) {
  const ada = await actor("ada", ["systems:write", "characters:read", "characters:write"]);
  const { versionId } = await publishSystem(ada, swordsAndOmens());
  const { characterId, revision } = await ada.command<Revision & { characterId: string }>(
    "POST /characters",
    {
      name: "Iona",
      systemVersionId: versionId,
      entityDefinitionId: "character",
      initialValues,
    },
    201,
  );
  const path = `/characters/${characterId}` as const;
  const act = (action: string, body: object, expected = 200) =>
    ada.command<Result>(`POST ${path}/actions/${action}`, body, expected);
  return {
    ada,
    path,
    revision,
    versionId,
    act,
    sheet: () => ada.json<Sheet>(`GET ${path}`),
    activity: () => ada.json<Activity>(`GET ${path}/activity?limit=100`),
  };
}

scenario(
  "character play: carry items and use what they grant",
  async ({ actor, phase }) => {
    const { ada, path, act, sheet, activity, ...hero } = await sheetOf(actor, { modifier: 2 });
    let { revision } = hero;
    const entries = `POST ${path}/entries` as const;

    await phase("The items the sheet offers");
    const { templates } = await ada.json<{
      templates: Array<{
        id: string;
        kind: string;
        label: string;
        fields: Array<{ id: string }>;
        grantedActions: Array<{ id: string; actionKind: string }>;
      }>;
    }>(`GET ${path}/templates`);
    expect(templates).toMatchObject([{ id: "sword", kind: "item", label: "Longsword" }]);
    expect(templates[0]!.fields.map((field) => field.id)).toEqual(["damage_bonus", "name", "fuel"]);
    expect(templates[0]!.grantedActions.map((action) => [action.id, action.actionKind])).toEqual([
      ["sword_hit", "roll"],
      ["sword_damage", "roll"],
      ["sword_salute", "roll"],
      ["sword_refuel", "resourceBump"],
      ["sword_pool", "roll"],
    ]);

    await phase("Add");
    const [swordId, noteId] = [randomUUID(), randomUUID()];
    const adding = {
      entryId: swordId,
      slotId: "inventory",
      templateId: "sword",
      values: { damage_bonus: 3 },
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    };
    const added = await ada.json<Result>(entries, adding);
    expect(added).toEqual({ characterId: expect.any(String), revision: revision + 1 });
    expect(await ada.json(entries, adding)).toEqual(added);
    ({ revision } = added);
    ({ revision } = await ada.command<Result>(entries, {
      entryId: noteId,
      slotId: "satchel",
      templateId: null,
      source: { kind: "personal" },
      values: { name: "Rope", notes: "Fifty feet" },
      quantity: 2,
      expectedRevision: revision,
    }));
    const carried = await sheet();
    // The template fills in what the command leaves out.
    expect(carried.entries.find((entry) => entry.entryId === swordId)).toEqual({
      entryId: swordId,
      slotId: "inventory",
      templateId: "sword",
      values: { damage_bonus: 3, name: "Binding name", fuel: { current: 2, max: 3 } },
    });
    expect(carried.entries.find((entry) => entry.entryId === noteId)).toEqual({
      entryId: noteId,
      slotId: "satchel",
      templateId: null,
      source: { kind: "personal" },
      values: { name: "Rope", notes: "Fifty feet" },
      quantity: 2,
    });

    await phase("Refuse what does not fit");
    const attempt = (body: object, status: number) =>
      ada.status(entries, status, {
        entryId: randomUUID(),
        slotId: "inventory",
        templateId: "sword",
        expectedRevision: revision,
        idempotencyKey: randomUUID(),
        ...body,
      });
    await attempt({ entryId: swordId }, 400);
    await attempt({ slotId: "backpack" }, 422);
    await attempt({ templateId: "axe" }, 422);
    await attempt({ values: { damage_bonus: 99 } }, 422);
    await attempt({ values: { colour: "red" } }, 422);
    await attempt({ quantity: 0 }, 400);
    await attempt({ extensionId: randomUUID() }, 422);
    await attempt({ expectedRevision: 1 }, 409);
    ({ revision } = await ada.command<Result>(entries, {
      entryId: randomUUID(),
      slotId: "satchel",
      templateId: "sword",
      expectedRevision: revision,
    }));
    await attempt({ slotId: "satchel" }, 422);

    await phase("Use a sword");
    const hit = await act("sword_hit", { entryId: swordId, inputs: {}, expectedRevision: revision });
    expect(hit.roll!.total).toBe(hit.roll!.dice[0]!.value + 5);
    expect(hit.roll).toMatchObject({
      actionId: "sword_hit",
      output: `Hit ${hit.roll!.total}`,
      audience: "owner_only",
    });
    // A roll changes nothing on the sheet, so the revision stays.
    expect(hit.revision).toBe(revision);
    const salute = await act("sword_salute", { entryId: swordId, expectedRevision: revision });
    expect(salute).toMatchObject({
      revision,
      roll: null,
      nominal: { actionId: "sword_salute", entryId: swordId, output: "You salute" },
    });
    ({ revision } = await act("sword_refuel", { entryId: swordId, expectedRevision: revision }));
    expect((await sheet()).entries.find((entry) => entry.entryId === swordId)!.values.fuel).toEqual({
      current: 3,
      max: 3,
    });
    await act("sword_hit", { entryId: noteId, expectedRevision: revision }, 422);
    await act("sword_hit", { entryId: randomUUID(), expectedRevision: revision }, 422);
    await act("no_such_action", { expectedRevision: revision }, 422);

    await phase("Edit, move and remove");
    ({ revision } = await ada.command<Result>(`PATCH ${path}/entries/${swordId}`, {
      values: { name: "Old blade" },
      expectedRevision: revision,
    }));
    expect((await sheet()).entries.find((entry) => entry.entryId === swordId)!.values).toMatchObject({
      damage_bonus: 3,
      name: "Old blade",
    });
    ({ revision } = await ada.command<Result>(`PATCH ${path}/entries/${noteId}`, {
      slotId: "inventory",
      quantity: 5,
      expectedRevision: revision,
    }));
    expect((await sheet()).entries.find((entry) => entry.entryId === noteId)).toMatchObject({
      slotId: "inventory",
      quantity: 5,
    });
    await ada.status(`PATCH ${path}/entries/${swordId}`, 422, {
      values: { damage_bonus: -1 },
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    await ada.status(`PATCH ${path}/entries/${randomUUID()}`, 400, {
      quantity: 1,
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    ({ revision } = await ada.command<Result>(`DELETE ${path}/entries/${swordId}`, {
      expectedRevision: revision,
    }));
    await ada.status(`DELETE ${path}/entries/${swordId}`, 400, {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    expect((await sheet()).entries).toHaveLength(2);

    await phase("Activity");
    expect((await activity()).events.map((event) => event.kind)).toEqual([
      "entry_removed",
      "entry_updated",
      "entry_updated",
      "character_action_executed",
      "character_action_executed",
      "character_action_executed",
      "entry_added",
      "entry_added",
      "entry_added",
      "character_created",
    ]);
  },
  { usesFixture: false },
);

scenario(
  "character play: draw from a deck of one's own",
  async ({ actor, phase }) => {
    const { ada, path, act, activity, versionId, ...hero } = await sheetOf(actor);
    const { revision } = hero;
    const decks = async () => (await ada.json<{ decks: unknown[] }>(`GET ${path}/decks`)).decks;

    await phase("Draw until the deck is empty");
    expect(await decks()).toEqual([{ deckId: "omen_deck", label: "Omen deck", total: 12, remaining: 12 }]);
    const drawing = { expectedRevision: revision, idempotencyKey: randomUUID() };
    const first = await ada.json<Result>(`POST ${path}/actions/read_omens`, drawing);
    expect(await ada.json(`POST ${path}/actions/read_omens`, drawing)).toEqual(first);
    const dealt = first.roll!.breakdown.cards!.drawn.map((card) => card.id);
    for (let draw = 0; draw < 5; draw++) {
      const { roll } = await act("read_omens", { expectedRevision: revision });
      dealt.push(...roll!.breakdown.cards!.drawn.map((card) => card.id));
    }
    expect(new Set(dealt).size).toBe(12);
    expect(await decks()).toMatchObject([{ remaining: 0 }]);
    await act("read_omens", { expectedRevision: revision }, 422);

    await phase("Shuffle");
    const shuffled = await act("gather_omens", { expectedRevision: revision });
    expect(shuffled).toMatchObject({ revision, roll: null });
    expect(await decks()).toMatchObject([{ remaining: 12 }]);
    expect(
      (await activity()).events.filter((event) => event.kind === "character_action_executed"),
    ).toHaveLength(7);

    await phase("A second character has a deck of its own");
    const other = await ada.command<Revision & { characterId: string }>(
      "POST /characters",
      { name: "Wren", systemVersionId: versionId, entityDefinitionId: "character" },
      201,
    );
    await ada.command(`POST /characters/${other.characterId}/actions/read_omens`, { expectedRevision: 1 });
    expect(await decks()).toMatchObject([{ remaining: 12 }]);

    await phase("The tables behind the rules");
    expect(await ada.json(`GET ${path}/reference-data`)).toEqual({
      datasets: [{ datasetId: "omens", label: "Omens", records: 12 }],
    });
    const { dataset } = await ada.json<{ dataset: { records: unknown[] } }>(
      `GET ${path}/reference-data/omens`,
    );
    expect(dataset.records).toHaveLength(12);
    expect(dataset.records[0]).toEqual({
      id: "ember_first",
      label: "First of Ember",
      values: { suit: "Ember", rank: 1 },
    });
    await ada.status(`GET ${path}/reference-data/no_such_table`, 404);
  },
  { usesFixture: false },
);

scenario(
  "character play: push a roll and apply a roll",
  async ({ actor, phase }) => {
    const { ada, path, act, sheet, activity, ...hero } = await sheetOf(actor, { ability: 6 });
    let { revision } = hero;
    const entryId = randomUUID();
    ({ revision } = await ada.command<Result>(`POST ${path}/entries`, {
      entryId,
      slotId: "inventory",
      templateId: "sword",
      expectedRevision: revision,
    }));

    await phase("Push");
    const rolling = { entryId, expectedRevision: revision, idempotencyKey: randomUUID() };
    const root = await ada.json<Result>(`POST ${path}/actions/sword_pool`, rolling);
    expect(await ada.json(`POST ${path}/actions/sword_pool`, rolling)).toEqual(root);
    const rollId = root.roll!.rollId!;
    expect(root.roll!.push).toMatchObject({ rollId, rootRollId: rollId, parentRollId: null, attempt: 0 });
    expect(await ada.json(`GET ${path}/rolls/${rollId}`)).toEqual(root.roll);
    const dice = root.roll!.dice.map((die) => die.id);
    expect(await ada.json(`GET ${path}/rolls/${rollId}/push-options`)).toEqual({
      canPush: true,
      reason: null,
      eligibleDiceIds: dice,
      revision,
      nextAttempt: 1,
      maxAttempts: 2,
    });
    await ada.status(`POST ${path}/rolls/${rollId}/push`, 409, {
      expectedRevision: revision - 1,
      idempotencyKey: randomUUID(),
    });
    const pushing = { expectedRevision: revision, idempotencyKey: randomUUID() };
    const child = await ada.json<Result>(`POST ${path}/rolls/${rollId}/push`, pushing);
    expect(await ada.json(`POST ${path}/rolls/${rollId}/push`, pushing)).toEqual(child);
    const childId = child.roll!.rollId!;
    expect(child.roll!.push).toMatchObject({
      rollId: childId,
      rootRollId: rollId,
      parentRollId: rollId,
      attempt: 1,
    });
    // One roll is pushed once; the next push starts from its result.
    expect(await ada.json(`GET ${path}/rolls/${rollId}/push-options`)).toMatchObject({
      canPush: false,
      reason: "parent_consumed",
    });
    await ada.status(`POST ${path}/rolls/${rollId}/push`, 409, {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    const last = await ada.command<Result>(`POST ${path}/rolls/${childId}/push`, {
      expectedRevision: revision,
    });
    expect(await ada.json(`GET ${path}/rolls/${last.roll!.rollId}/push-options`)).toMatchObject({
      canPush: false,
      reason: "exhausted",
    });
    await ada.status(`POST ${path}/rolls/${last.roll!.rollId}/push`, 422, {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });
    await ada.status(`GET ${path}/rolls/${randomUUID()}`, 404);
    await ada.status(`POST ${path}/rolls/${randomUUID()}/push`, 404, {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });

    await phase("A roll whose source is gone cannot be pushed");
    const orphan = await act("sword_pool", { entryId, expectedRevision: revision });
    ({ revision } = await ada.command<Result>(`DELETE ${path}/entries/${entryId}`, {
      expectedRevision: revision,
    }));
    expect(await ada.json(`GET ${path}/rolls/${orphan.roll!.rollId}/push-options`)).toMatchObject({
      canPush: false,
      reason: "source_unavailable",
    });
    await ada.status(`POST ${path}/rolls/${orphan.roll!.rollId}/push`, 422, {
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    });

    await phase("Apply a roll to a resource");
    const sword = randomUUID();
    ({ revision } = await ada.command<Result>(`POST ${path}/entries`, {
      entryId: sword,
      slotId: "inventory",
      templateId: "sword",
      expectedRevision: revision,
    }));
    const damage = await act("sword_damage", { entryId: sword, expectedRevision: revision });
    const { rolls } = await ada.json<{ rolls: Array<{ rollId: string; output: string; total: number }> }>(
      `GET ${path}/applicable-rolls`,
    );
    expect(rolls[0]).toMatchObject({ output: damage.roll!.output, total: damage.roll!.total });
    const applying = {
      rollId: rolls[0]!.rollId,
      direction: "subtract",
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    };
    const applied = await ada.json<Result>(`POST ${path}/resources/health/apply-roll`, applying);
    expect(applied.revision).toBe(revision + 1);
    expect(await ada.json(`POST ${path}/resources/health/apply-roll`, applying)).toEqual(applied);
    expect((await sheet()).values.health).toEqual({ current: Math.max(0, 10 - damage.roll!.total), max: 10 });
    await ada.status(`POST ${path}/resources/health/apply-roll`, 404, {
      ...applying,
      rollId: randomUUID(),
      expectedRevision: applied.revision,
      idempotencyKey: randomUUID(),
    });
    const kinds = (await activity()).events.map((event) => event.kind);
    expect(kinds[0]).toBe("character_roll_applied");
    expect(kinds.filter((kind) => kind === "character_roll_pushed")).toHaveLength(2);

    await phase("What only a campaign has");
    await act("check", { audience: "campaign", expectedRevision: applied.revision }, 400);
    await act("check", { audience: "gm_only", expectedRevision: applied.revision }, 400);
    await act("check", { targetCharacterId: randomUUID(), expectedRevision: applied.revision }, 400);
  },
  { usesFixture: false },
);
