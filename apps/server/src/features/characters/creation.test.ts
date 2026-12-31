import type {
  CharacterLibrary,
  CharacterPage,
  CharacterPlay,
  CharacterSheet,
  CreationOptions,
  EntryTemplates,
} from "@sweetroll/contracts";
import { d20Document, derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { createTestCharacter, type Failure, publishRules, testCharacter } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import {
  compiledExtension,
  compiledPackage,
  insertSystem,
  insertVersion,
  packDocument,
} from "../../testing/systems.ts";

type Versions = { versions: { versionId: string; systemName: string }[]; nextCursor: string | null };
type Created = { characterId: string; revision: number } & Failure;

describe.skipIf(!hasTestDatabase)("creating and reading characters", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let ada: TestClient;
  let bob: TestClient;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
  });

  const create = (client: TestClient, systemVersionId: string, more: object = {}) =>
    client.call<Created>("POST", "/characters", {
      name: "Aria",
      systemVersionId,
      entityDefinitionId: "character",
      ...key(),
      ...more,
    });

  async function extensionOf(systemId: string, versionId: string, access = "public") {
    const base = compiledPackage(systemId);
    const extensionId = await insertSystem(db.pool, { ownerId: ada.userId, access, baseSystemId: systemId });
    const pkg = compiledExtension(extensionId, { ...base, versionId });
    await insertVersion(db.pool, extensionId, pkg, { baseVersionId: versionId });
    return { extensionId, versionId: pkg.versionId };
  }

  it("lists versions by name, then newest first, in pages", async () => {
    const mine = await insertSystem(db.pool, { ownerId: ada.userId });
    const old = await insertVersion(db.pool, mine, compiledPackage(mine, d20Document, "1.0.0"));
    const newer = await insertVersion(db.pool, mine, compiledPackage(mine, d20Document, "1.1.0"));
    await db.pool.query("UPDATE systems SET name = '100% Äventyr' WHERE id = $1", [mine]);
    const list = async (query: string, client = ada) =>
      (await client.call<Versions>("GET", `/characters/creation-versions?${query}`)).body;

    expect((await list(`systemId=${mine}`)).versions.map((version) => version.versionId)).toEqual([
      newer,
      old,
    ]);
    expect((await list(`systemId=${mine}`, bob)).versions).toEqual([]);
    // The search text is no pattern.
    expect((await list("q=0%25%20%C3%A4")).versions).toHaveLength(2);
    expect((await list("q=1%25")).versions).toEqual([]);
    expect((await list(`systemId=${mine}&latest=true`)).versions.map((version) => version.versionId)).toEqual(
      [newer],
    );
    const chosen = await ada.call("GET", `/characters/creation-options?systemVersionId=${old}`);
    expect(chosen.body).toMatchObject({
      systemId: mine,
      systemName: "100% Äventyr",
      semanticVersion: "1.0.0",
    });

    const first = await list(`systemId=${mine}&limit=1`);
    expect(first.versions).toMatchObject([{ versionId: newer, systemName: "100% Äventyr" }]);
    const second = await list(`systemId=${mine}&limit=1&cursor=${first.nextCursor}`);
    expect(second).toMatchObject({ versions: [{ versionId: old }], nextCursor: null });
    const wrong = await ada.call("GET", "/characters/creation-versions?cursor=next");
    expect(wrong.status).toBe(400);
  });

  it("offers only the extensions that fit the version", async () => {
    const { systemId, versionId } = await publishRules(db.pool, bob);
    const fits = await extensionOf(systemId, versionId);
    await extensionOf(systemId, versionId, "private").then(({ extensionId }) =>
      db.pool.query("UPDATE systems SET owner_id = $2 WHERE id = $1", [extensionId, ada.userId]),
    );
    const read = async (client: TestClient) =>
      (await client.call<CreationOptions>("GET", `/characters/creation-options?systemVersionId=${versionId}`))
        .body;
    expect((await read(bob)).extensions).toMatchObject([fits]);
    expect((await read(ada)).extensions).toHaveLength(2);

    const composed = await create(ada, versionId, { extensions: [fits] });
    expect(composed.status).toBe(201);
    const { templates } = await testCharacter(ada, composed.body.characterId).get<EntryTemplates>(
      "/templates",
    );
    expect(templates.at(-1)).toMatchObject({
      id: "frost_pack_cloak",
      source: { kind: "system", templateId: "frost_pack_cloak", extensionId: fits.extensionId },
    });
  });

  it("does not offer an extension that needs what the version lacks", async () => {
    const gritty = derivedTemplateDocument();
    gritty.entities[0]?.fields.push({
      kind: "boolean",
      id: "gritty",
      label: "Gritty",
      required: false,
      default: false,
    });
    const systemId = await insertSystem(db.pool, { ownerId: ada.userId });
    const base = compiledPackage(systemId, gritty, "1.0.0");
    await insertVersion(db.pool, systemId, base);
    const plain = await insertVersion(
      db.pool,
      systemId,
      compiledPackage(systemId, derivedTemplateDocument(), "2.0.0"),
    );
    const extensionId = await insertSystem(db.pool, { ownerId: ada.userId, baseSystemId: systemId });
    const needy = structuredClone(packDocument);
    needy.expressions = [
      { id: "grit", context: "roll", resultType: "number", source: "if(fields.gritty, 1, 0)", fallback: 0 },
    ];
    needy.templates[0]?.grantedActions.push({
      kind: "roll",
      id: "dig_in",
      label: "Dig in",
      expressionId: "grit",
      inputs: [],
      outputTemplate: "{total}",
    });
    const pkg = compiledExtension(extensionId, base, needy);
    await insertVersion(db.pool, extensionId, pkg, { baseVersionId: base.versionId });
    const offered = async (versionId: string) => {
      const path = `/characters/creation-options?systemVersionId=${versionId}`;
      return (await ada.call<CreationOptions>("GET", path)).body.extensions;
    };
    expect(await offered(base.versionId)).toMatchObject([{ extensionId }]);
    expect(await offered(plain)).toEqual([]);
    expect(
      (await create(ada, plain, { extensions: [{ extensionId, versionId: pkg.versionId }] })).status,
    ).toBe(422);
  });

  it("creates once per key, and answers a retry after the rules have closed", async () => {
    const { systemId, versionId } = await publishRules(db.pool, bob);
    const command = { ...key(), name: "  Aria  ", initialValues: { ability: 14 } };
    const first = await create(ada, versionId, command);
    expect(first).toMatchObject({ status: 201, body: { revision: 1 } });
    await db.pool.query("UPDATE systems SET lifecycle = 'archived' WHERE id = $1", [systemId]);
    const again = await create(ada, versionId, command);
    expect(again).toMatchObject({ status: 201, body: first.body });
    expect(again.headers["idempotent-replay"]).toBe("true");
    expect((await create(ada, versionId, { ...command, name: "Other" })).body.error.code).toBe(
      "idempotency_mismatch",
    );
    expect((await create(ada, versionId)).status).toBe(404);

    const { rows } = await db.pool.query(
      `SELECT a.kind, a.character_revision, a.payload, l.kind AS audited FROM activity a
       JOIN audit_log l ON l.scope_id = a.character_id WHERE a.character_id = $1`,
      [first.body.characterId],
    );
    expect(rows).toEqual([
      {
        kind: "character_created",
        character_revision: 1,
        payload: { entityDefinitionId: "character" },
        audited: "character_created",
      },
    ]);
    expect(await testCharacter(ada, first.body.characterId).sheet()).toMatchObject({ name: "Aria" });
  });

  it("refuses versions and extensions that do not belong together", async () => {
    const { systemId, versionId } = await publishRules(db.pool, bob);
    const other = await publishRules(db.pool, bob);
    const pack = await extensionOf(systemId, versionId);
    const hidden = await extensionOf(systemId, versionId, "private");
    const elsewhere = await extensionOf(other.systemId, other.versionId);
    const attempts: [object, number][] = [
      [{ extensions: [pack, pack] }, 400],
      [{ extensions: [{ ...pack, versionId: versionId }] }, 404],
      [{ extensions: [{ ...pack, extensionId: hidden.extensionId }] }, 404],
      [{ extensions: [hidden] }, 404],
      [{ extensions: [elsewhere] }, 404],
      [{ systemVersionId: pack.versionId }, 404],
      [{ entityDefinitionId: "dragon" }, 404],
      [{ initialValues: { ability: 99 } }, 422],
      [{ presetId: "ready_made" }, 422],
    ];
    for (const [more, status] of attempts) {
      expect([more, (await create(bob, versionId, more)).status]).toEqual([more, status]);
    }
    // IDs are the same in capitals, and are stored as the database writes them.
    const spelled = { extensionId: pack.extensionId.toUpperCase(), versionId: pack.versionId.toUpperCase() };
    const { body } = await create(bob, versionId, { extensions: [spelled] });
    expect((await testCharacter(bob, body.characterId).sheet()).extensions).toEqual([pack]);
  });

  it("keeps the versions of a character, and their systems, from deletion", async () => {
    const { systemId, versionId } = await publishRules(db.pool, bob);
    const pack = await extensionOf(systemId, versionId);
    const unused = await extensionOf(systemId, versionId);
    await createTestCharacter(bob, versionId, { extensions: [pack] });
    const remove = async (id: string, client: TestClient) =>
      (await client.call("DELETE", `/systems/${id}`)).status;
    expect(await remove(unused.extensionId, ada)).toBe(200);
    expect(await remove(pack.extensionId, ada)).toBe(409);
    expect(await remove(systemId, bob)).toBe(409);
  });

  it("creates nothing on rules that are being deleted", async () => {
    const { systemId, versionId } = await publishRules(db.pool, bob);
    const deleting = await db.pool.connect();
    try {
      await deleting.query("BEGIN");
      await deleting.query("DELETE FROM systems WHERE id = $1", [systemId]);
      const creating = create(ada, versionId);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await deleting.query("COMMIT");
      expect((await creating).status).toBe(404);
    } finally {
      deleting.release();
    }
  });

  it("either creates or deletes when both happen at once", async () => {
    for (let round = 0; round < 6; round++) {
      const { systemId, versionId } = await publishRules(db.pool, bob);
      const [created, deleted] = await Promise.all([
        create(ada, versionId),
        bob.call("DELETE", `/systems/${systemId}`),
      ]);
      expect([
        [201, 409],
        [404, 200],
      ]).toContainEqual([created.status, deleted.status]);
    }
  });

  it.each(["/characters", "/characters/library"])("lists characters in pages at %s", async (path) => {
    const { versionId } = await publishRules(db.pool, bob);
    const names = ["One", "Two", "Three"];
    for (const name of names) await createTestCharacter(ada, versionId, { name });
    // Characters that changed in the same millisecond are still each listed once.
    await db.pool.query("UPDATE characters SET updated_at = now() WHERE owner_id = $1", [ada.userId]);
    await db.pool.query("UPDATE characters SET updated_at = date_trunc('milliseconds', updated_at)");
    const seen: string[] = [];
    let cursor = "";
    for (let page = 0; page < 3; page++) {
      const { body } = await ada.call<CharacterPage>("GET", `${path}?limit=1${cursor}`);
      seen.push(...body.characters.map(({ name }) => name));
      cursor = `&cursor=${body.nextCursor}`;
    }
    expect(cursor).toBe("&cursor=null");
    expect(seen.sort()).toEqual([...names].sort());
    expect((await bob.call<CharacterPage>("GET", path)).body.characters).toEqual([]);
  });

  it("tells the archived characters of a person from the others", async () => {
    const { versionId } = await publishRules(db.pool, bob);
    const hero = await createTestCharacter(ada, versionId, { name: "Åsa" });
    const find = async (query: string) =>
      (await ada.call<CharacterLibrary>("GET", `/characters/library?${query}`)).body.characters;
    expect(await find("lifecycle=active")).toEqual([
      {
        characterId: hero.characterId,
        name: "Åsa",
        systemName: "Test rules",
        campaign: null,
        portraitFileId: null,
        revision: 1,
        lifecycle: "active",
        playable: true,
        rights: { manage: true, own: true },
        updatedAt: expect.any(String),
      },
    ]);
    await createTestCharacter(ada, versionId, { name: "Bo" });
    await hero.send("PATCH", "", { command: "archive" });
    expect(await find("lifecycle=active")).toMatchObject([{ name: "Bo" }]);
    expect(await find("lifecycle=archived")).toMatchObject([{ name: "Åsa", playable: false }]);
    expect(await find("")).toHaveLength(2);
  });

  it("gives a client the whole sheet in one read", async () => {
    const { versionId } = await publishRules(db.pool, bob);
    const hero = await createTestCharacter(ada, versionId, { initialValues: { modifier: 2 } });
    const play = await hero.get<CharacterPlay>("/play");
    expect(play).toMatchObject({
      character: await hero.sheet(),
      rules: { semanticVersion: "1.0.0", extensions: [] },
      campaignName: null,
      playable: true,
      rights: { manage: true, own: true },
      portrait: { revision: 0, portrait: null },
      entryImages: [],
      decks: [],
      applicableRolls: [],
    });
    expect(play.character.derivedValues).toEqual({ defense: 12 });
    expect(play.view.sheets.length).toBeGreaterThan(0);
    for (const below of ["", "/play", "/templates", "/decks", "/applicable-rolls", "/reference-data"]) {
      expect((await bob.call("GET", hero.path + below)).status).toBe(404);
    }
    expect((await bob.call<CharacterSheet>("GET", `/characters/${versionId}`)).status).toBe(404);
  });
});
