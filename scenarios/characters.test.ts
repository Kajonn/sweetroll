import { randomUUID } from "node:crypto";
import { d20Document } from "@sweetroll/rules/fixtures";
import { expect } from "vitest";
import { emberTrailDocument } from "./fixtures/ember-trail/document.ts";
import { publishSystem, type Revision } from "./publish.ts";
import { scenario } from "./runner.ts";

/**
 * A character's life outside play through public API v1: choosing rules,
 * creating, listing, editing, archiving, copying, handing over and exporting.
 */
type Created = Revision & { characterId: string };
type Summary = Revision & {
  characterId: string;
  name: string;
  lifecycle: string;
  systemVersionId: string;
  entityDefinitionId: string;
  updatedAt: string;
};
type Sheet = Summary & {
  createdAt: string;
  ownerId: string | null;
  campaign: unknown;
  extensions: unknown[];
  values: Record<string, unknown>;
  entries: unknown[];
  derivedValues: Record<string, unknown>;
  validations: Array<{ validationId: string }>;
};
type Page = { characters: Summary[]; nextCursor: string | null };
type Activity = {
  events: Array<{
    eventId: string;
    kind: string;
    characterRevision: number;
    payload: Record<string, unknown>;
  }>;
  nextCursor: string | null;
};
type Versions = {
  versions: Array<{
    versionId: string;
    systemId: string;
    systemName: string;
    semanticVersion: string;
    createdAt: string;
  }>;
  nextCursor: string | null;
};

const creator = ["systems:read", "systems:write", "characters:read", "characters:write"] as const;
const player = ["characters:read", "characters:write"] as const;

scenario(
  "characters: choose the rules and create",
  async ({ actor, phase }) => {
    const ada = await actor("ada", creator);
    const bob = await actor("bob", player);
    const document = structuredClone(d20Document);
    document.metadata.name = `Quiet Hills ${randomUUID().slice(0, 8)}`;
    const { systemId, versionId } = await publishSystem(ada, document);
    const versionsOf = (query: string) => `GET /characters/creation-versions?${query}` as const;
    const optionsOf = (id: string) => `GET /characters/creation-options?systemVersionId=${id}` as const;

    await phase("Only the owner finds a private system");
    const own = await ada.json<Versions>(versionsOf(`systemId=${systemId}`));
    expect(own).toEqual({
      versions: [
        {
          versionId,
          systemId,
          systemName: document.metadata.name,
          semanticVersion: "1.0.0",
          createdAt: expect.any(String),
        },
      ],
      nextCursor: null,
    });
    expect(await bob.json(versionsOf(`systemId=${systemId}`))).toEqual({ versions: [], nextCursor: null });
    await bob.status(optionsOf(versionId), 404);
    const build = { name: "Aria", systemVersionId: versionId, entityDefinitionId: "character" };
    await bob.status("POST /characters", 404, { ...build, idempotencyKey: randomUUID() });

    await phase("A link opens it, a public one is found by name");
    await ada.json(`PUT /systems/${systemId}/sharing`, { access: "link" });
    expect(await bob.json(versionsOf(`systemId=${systemId}`))).toEqual({ versions: [], nextCursor: null });
    const options = await bob.json<{
      versionId: string;
      packageChecksum: string;
      templates: unknown[];
      extensions: unknown[];
      entities: Array<{
        id: string;
        label: string;
        kind: string;
        slots: unknown[];
        fields: Array<{ id: string; kind: string }>;
      }>;
    }>(optionsOf(versionId));
    expect(options).toMatchObject({
      versionId,
      templates: [],
      extensions: [],
      entities: [{ id: "character", label: "Character", kind: "playable", slots: [] }],
    });
    // Computed fields are not filled in, so they are not offered.
    expect(options.entities[0]!.fields.map((field) => field.id)).toEqual([
      "ability",
      "modifier",
      "proficient",
      "ancestry",
      "health",
    ]);
    await ada.json(`PUT /systems/${systemId}/sharing`, { access: "public" });
    const search = `q=${encodeURIComponent(document.metadata.name.toUpperCase())}`;
    expect(
      (await bob.json<Versions>(versionsOf(search))).versions.map((version) => version.versionId),
    ).toEqual([versionId]);
    await bob.status(optionsOf(randomUUID()), 404);

    await phase("Create with starting values");
    const command = {
      ...build,
      name: "Aria of the Hills",
      idempotencyKey: randomUUID(),
      initialValues: { ability: 14, modifier: 2, ancestry: "elf", health: { current: 8, max: 12 } },
    };
    const created = await bob.json<Created>("POST /characters", command, 201);
    expect(created.revision).toBe(1);
    expect(await bob.json("POST /characters", command, 201)).toEqual(created);
    await bob.status("POST /characters", 409, { ...command, name: "Someone else" });
    const sheet = await bob.json<Sheet>(`GET /characters/${created.characterId}`);
    expect(sheet).toEqual({
      characterId: created.characterId,
      name: "Aria of the Hills",
      systemVersionId: versionId,
      entityDefinitionId: "character",
      revision: 1,
      lifecycle: "active",
      ownerId: bob.actorId,
      campaign: null,
      extensions: [],
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      values: {
        ability: 14,
        modifier: 2,
        proficient: false,
        ancestry: "elf",
        health: { current: 8, max: 12 },
      },
      entries: [],
      derivedValues: { defense: 12 },
      validations: [],
    });
    await ada.status(`GET /characters/${created.characterId}`, 404);

    await phase("Refuse what the rules do not allow");
    for (const initialValues of [
      { ability: 99 },
      { defense: 3 },
      { no_such_field: 1 },
      { health: { current: 20, max: 12 } },
      { ancestry: "orc" },
    ]) {
      await bob.status("POST /characters", 422, { ...build, initialValues, idempotencyKey: randomUUID() });
    }
    await bob.status("POST /characters", 404, {
      ...build,
      entityDefinitionId: "dragon",
      idempotencyKey: randomUUID(),
    });
    await bob.status("POST /characters", 400, { ...build, name: "   ", idempotencyKey: randomUUID() });
    await bob.status("POST /characters", 400, build);

    await phase("Archived rules take no new characters");
    await ada.json(`PATCH /systems/${systemId}`, { lifecycle: "archived" });
    expect(await ada.json(versionsOf(`systemId=${systemId}`))).toEqual({ versions: [], nextCursor: null });
    await bob.status("POST /characters", 404, { ...build, idempotencyKey: randomUUID() });
    // The character that exists keeps working, and its rules cannot be deleted.
    expect(await bob.json(`GET /characters/${created.characterId}`)).toEqual(sheet);
    await ada.status(`DELETE /systems/${systemId}`, 409);
  },
  { usesFixture: false },
);

scenario(
  "characters: ready-made characters and people the rules keep for the GM",
  async ({ actor }) => {
    const ada = await actor("ada", creator);
    const { versionId } = await publishSystem(ada, structuredClone(emberTrailDocument));
    const options = await ada.json<{
      entities: Array<{ id: string; kind: string; presets?: Array<{ id: string; label: string }> }>;
    }>(`GET /characters/creation-options?systemVersionId=${versionId}`);
    expect(options.entities).toMatchObject([
      { id: "hero", kind: "playable" },
      {
        id: "beast",
        kind: "npc",
        presets: [
          { id: "ash_wolf", label: "Ash wolf" },
          { id: "cinder_boar", label: "Cinder boar" },
        ],
      },
    ]);
    await ada.status("POST /characters", 422, {
      name: "Wolf",
      systemVersionId: versionId,
      entityDefinitionId: "beast",
      presetId: "ash_wolf",
      idempotencyKey: randomUUID(),
    });

    // The same creatures as ready-made characters that anyone may play.
    const document = structuredClone(emberTrailDocument);
    document.entities.find((entity) => entity.id === "beast")!.kind = "playable";
    const open = await publishSystem(ada, document);
    const build = { name: "Ash", systemVersionId: open.versionId, entityDefinitionId: "beast" };
    const wolf = await ada.command<Created>(
      "POST /characters",
      { ...build, presetId: "ash_wolf", initialValues: { guard: 14 } },
      201,
    );
    expect((await ada.json<Sheet>(`GET /characters/${wolf.characterId}`)).values).toMatchObject({
      guard: 14,
      bite_die: 6,
      bite_bonus: 2,
      hp: { current: 6, max: 6 },
    });
    await ada.status("POST /characters", 422, {
      ...build,
      presetId: "no_such_preset",
      idempotencyKey: randomUUID(),
    });
  },
  { usesFixture: false },
);

scenario(
  "characters: list, rename, archive, recover, copy and hand over",
  async ({ actor, phase, versionId }) => {
    const ada = await actor("ada", creator);
    const cara = await actor("cara", player);
    const create = (name: string) =>
      ada.command<Created>(
        "POST /characters",
        { name, systemVersionId: versionId, entityDefinitionId: "character" },
        201,
      );

    await phase("List, the last changed first");
    const first = await create("First");
    const second = await create("Second");
    const third = await create("Third");
    const renamed = await ada.command<Created & { roll: null; nominal: null }>(
      `PATCH /characters/${first.characterId}`,
      { command: "rename", name: "First again", expectedRevision: 1 },
    );
    expect(renamed).toEqual({ characterId: first.characterId, revision: 2, roll: null, nominal: null });
    const page = await ada.json<Page>("GET /characters?limit=2");
    expect(page.characters.map(({ name, revision }) => ({ name, revision }))).toEqual([
      { name: "First again", revision: 2 },
      { name: "Third", revision: 1 },
    ]);
    const rest = await ada.json<Page>(
      `GET /characters?limit=2&cursor=${encodeURIComponent(page.nextCursor!)}`,
    );
    expect(rest).toMatchObject({ characters: [{ characterId: second.characterId }], nextCursor: null });
    expect(await cara.json("GET /characters")).toEqual({ characters: [], nextCursor: null });

    await phase("Archive and recover");
    const path = `/characters/${first.characterId}` as const;
    await ada.status(`PATCH ${path}`, 409, {
      command: "archive",
      expectedRevision: 1,
      idempotencyKey: randomUUID(),
    });
    const archived = await ada.command<Created>(`PATCH ${path}`, { command: "archive", expectedRevision: 2 });
    expect(archived.revision).toBe(3);
    expect((await ada.json<Sheet>(`GET ${path}`)).lifecycle).toBe("archived");
    await ada.status(`POST ${path}/fields/modifier/set`, 409, {
      value: 3,
      expectedRevision: 3,
      idempotencyKey: randomUUID(),
    });
    await ada.status(`POST ${path}/actions/check`, 409, {
      expectedRevision: 3,
      idempotencyKey: randomUUID(),
    });
    await ada.status(`POST ${path}/duplicate`, 409, { idempotencyKey: randomUUID() });
    const recovered = await ada.command<Created>(`PATCH ${path}`, {
      command: "recover",
      expectedRevision: 3,
    });
    expect(recovered.revision).toBe(4);
    ({ revision: recovered.revision } = await ada.command<Created>(`POST ${path}/fields/modifier/set`, {
      value: 3,
      expectedRevision: 4,
    }));

    await phase("Copy");
    const copying = { idempotencyKey: randomUUID() };
    const copy = await ada.json<Created>(`POST ${path}/duplicate`, copying, 201);
    expect(copy.revision).toBe(1);
    expect(copy.characterId).not.toBe(first.characterId);
    expect(await ada.json(`POST ${path}/duplicate`, copying, 201)).toEqual(copy);
    const original = await ada.json<Sheet>(`GET ${path}`);
    const copied = await ada.json<Sheet>(`GET /characters/${copy.characterId}`);
    expect(copied).toMatchObject({ values: original.values, ownerId: ada.actorId, lifecycle: "active" });
    await ada.command(`POST /characters/${copy.characterId}/fields/modifier/set`, {
      value: -1,
      expectedRevision: 1,
    });
    expect((await ada.json<Sheet>(`GET ${path}`)).values.modifier).toBe(3);

    await phase("Export");
    expect(await ada.json(`POST ${path}/exports`)).toEqual({
      schemaVersion: "1.0",
      mediaType: "application/vnd.sweetroll.character+json;version=1",
      characterId: first.characterId,
      name: "First again",
      entityDefinitionId: "character",
      lifecycle: "active",
      createdAt: original.createdAt,
      updatedAt: original.updatedAt,
      systemVersionId: versionId,
      packageChecksum: expect.any(String),
      revision: 5,
      state: { schemaVersion: "1.0", values: original.values, entries: {} },
    });

    await phase("Activity, newest first");
    const activity = await ada.json<Activity>(`GET ${path}/activity?limit=100`);
    expect(activity.events.map(({ kind, characterRevision }) => [kind, characterRevision])).toEqual([
      ["character_field_set", 5],
      ["character_recovered", 4],
      ["character_archived", 3],
      ["character_renamed", 2],
      ["character_created", 1],
    ]);
    const newest = await ada.json<Activity>(`GET ${path}/activity?limit=2`);
    expect(newest.events).toEqual(activity.events.slice(0, 2));
    const older = await ada.json<Activity>(
      `GET ${path}/activity?limit=100&cursor=${encodeURIComponent(newest.nextCursor!)}`,
    );
    expect(older).toEqual({ events: activity.events.slice(2), nextCursor: null });
    expect(
      (await ada.json<Activity>(`GET /characters/${copy.characterId}/activity`)).events.map(
        (event) => event.kind,
      ),
    ).toEqual(["character_field_set", "character_duplicated"]);

    await phase("Hand over");
    await ada.status(`POST ${path}/ownership-transfer`, 422, {
      toUserId: randomUUID(),
      expectedRevision: 5,
      idempotencyKey: randomUUID(),
    });
    const handed = await ada.command<Created>(`POST ${path}/ownership-transfer`, {
      toUserId: cara.actorId,
      expectedRevision: 5,
    });
    expect(handed).toEqual({ characterId: first.characterId, revision: 6 });
    await ada.status(`GET ${path}`, 404);
    expect(await cara.json<Sheet>(`GET ${path}`)).toMatchObject({
      ownerId: cara.actorId,
      values: original.values,
      revision: 6,
    });
    expect(
      (await ada.json<Page>("GET /characters")).characters.map(({ characterId }) => characterId).sort(),
    ).toEqual([copy.characterId, second.characterId, third.characterId].sort());
    expect(
      (await cara.json<Page>("GET /characters")).characters.map(({ characterId }) => characterId),
    ).toEqual([first.characterId]);
  },
);

scenario("characters: a stranger is refused on every route", async ({ actor, phase, versionId, png }) => {
  const ada = await actor("ada", creator);
  const stranger = await actor("bob", player);
  const reader = await actor("dan", ["characters:read"]);
  const hero = await ada.command<Created>(
    "POST /characters",
    { name: "Aria", systemVersionId: versionId, entityDefinitionId: "character" },
    201,
  );
  const path = `/characters/${hero.characterId}` as const;
  const [entryId, rollId, fileId] = [randomUUID(), randomUUID(), randomUUID()];
  const revision = { expectedRevision: 1 };
  const portrait = { expectedCharacterRevision: 1, expectedPortraitRevision: 0 };
  const image = { expectedCharacterRevision: 1, expectedImageRevision: 0 };
  const upload = { description: "A face", contentType: "image/png", dataBase64: await png("#336699") };
  const target = { systemVersionId: versionId, extensions: [] };

  const reads = [
    "",
    "/templates",
    "/decks",
    "/applicable-rolls",
    "/reference-data",
    "/reference-data/omens",
    `/rolls/${rollId}`,
    `/rolls/${rollId}/push-options`,
    "/activity",
    "/composition-options",
    "/portrait",
    "/portrait/thumbnail",
    `/portrait/${fileId}`,
    `/portrait/${fileId}/thumbnail`,
    `/entries/${entryId}/image`,
    `/entries/${entryId}/image/thumbnail`,
    `/entries/${entryId}/image/${fileId}`,
    `/entries/${entryId}/image/${fileId}/thumbnail`,
  ];
  const writes = [
    [`PATCH ${path}`, { command: "rename", name: "Mine", ...revision }],
    [`POST ${path}/duplicate`, {}],
    [`POST ${path}/ownership-transfer`, { toUserId: stranger.actorId, ...revision }],
    [`POST ${path}/fields/modifier/set`, { value: 1, ...revision }],
    [`POST ${path}/resources/health/bump`, { direction: "down", ...revision }],
    [`POST ${path}/resources/health/adjust`, { delta: -1, ...revision }],
    [`PUT ${path}/resources/health`, { current: 1, ...revision }],
    [`POST ${path}/resources/health/apply-roll`, { rollId, direction: "subtract", ...revision }],
    [`POST ${path}/entries`, { entryId, slotId: "inventory", templateId: null, ...revision }],
    [`PATCH ${path}/entries/${entryId}`, { quantity: 2, ...revision }],
    [`DELETE ${path}/entries/${entryId}`, revision],
    [`POST ${path}/actions/check`, revision],
    [`POST ${path}/rolls/${rollId}/push`, revision],
    [`PUT ${path}/portrait`, { ...portrait, ...upload }],
    [`DELETE ${path}/portrait`, portrait],
    [`PUT ${path}/entries/${entryId}/image`, { ...image, ...upload }],
    [`DELETE ${path}/entries/${entryId}/image`, image],
    [`POST ${path}/composition`, { target, ...revision }],
  ] as const;

  await phase("Reads");
  for (const read of reads) await stranger.status(`GET ${path}${read}`, 404);
  await stranger.status(`POST ${path}/exports`, 404);
  await stranger.status(`POST ${path}/composition-check`, 404, { target });
  await phase("Writes");
  for (const [line, body] of writes)
    await stranger.status(line, 404, { ...body, idempotencyKey: randomUUID() });
  await phase("A token that may only read");
  for (const [line, body] of writes)
    await reader.status(line, 403, { ...body, idempotencyKey: randomUUID() });
  await reader.status("POST /characters", 403, {
    name: "Mine",
    systemVersionId: versionId,
    entityDefinitionId: "character",
    idempotencyKey: randomUUID(),
  });
  expect(await ada.json(`GET ${path}`)).toMatchObject({ name: "Aria", revision: 1 });
});
