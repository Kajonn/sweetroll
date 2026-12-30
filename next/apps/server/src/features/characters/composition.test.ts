import type {
  CharacterActivity,
  CharacterCompositionCheck,
  CharacterMutation,
  Composition,
  CompositionOptions,
} from "@sweetroll/contracts";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1, SystemPackageV1 } from "@sweetroll/rules/package";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { createTestCharacter, type Failure, type TestCharacter } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { compiledExtension, compiledPackage, insertSystem, insertVersion } from "../../testing/systems.ts";

/** The first rules with one field more. */
function withLuck(): SystemDocumentV1 {
  const document = derivedTemplateDocument();
  const luck = { kind: "integer", id: "luck", label: "Luck", default: 3, min: 0, max: 9, step: 1 } as const;
  document.entities[0]?.fields.push({ ...luck, required: true });
  return document;
}

/** The first rules for much stronger characters. */
function forTheStrong(): SystemDocumentV1 {
  const document = derivedTemplateDocument();
  const ability = document.entities[0]?.fields.find(({ id }) => id === "ability");
  if (ability?.kind === "integer") Object.assign(ability, { min: 15, default: 16 });
  return document;
}

describe.skipIf(!hasTestDatabase)("moving a character to other rules", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let author: TestClient;
  let ada: TestClient;
  let bob: TestClient;
  let systemId: string;
  let base: SystemPackageV1;
  let extension: { extensionId: string; versionId: string };
  let hero: TestCharacter;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    [author, ada, bob] = (await Promise.all(
      ["author", "ada", "bob"].map((name) => clientFor(app, name)),
    )) as [TestClient, TestClient, TestClient];
    systemId = await insertSystem(db.pool, { ownerId: author.userId, access: "public" });
    base = compiledPackage(systemId, derivedTemplateDocument());
    await insertVersion(db.pool, systemId, base);
    const extensionId = await insertSystem(db.pool, {
      ownerId: author.userId,
      access: "public",
      baseSystemId: systemId,
    });
    const pack = compiledExtension(extensionId, base);
    await insertVersion(db.pool, extensionId, pack, { baseVersionId: base.versionId });
    extension = { extensionId, versionId: pack.versionId };
    hero = await createTestCharacter(ada, base.versionId);
  });

  const publish = (document: SystemDocumentV1, version: string) =>
    insertVersion(db.pool, systemId, compiledPackage(systemId, document, version));
  const rules = (systemVersionId: string, ...extensions: Composition["extensions"]): Composition => ({
    systemVersionId,
    extensions,
  });
  const move = (target: Composition, more: object = {}, client = ada) =>
    hero.send("POST", "/composition", { target, ...more }, client);
  const check = (target: Composition, client = ada) =>
    client.call<CharacterCompositionCheck & Failure>("POST", `${hero.path}/composition-check`, { target });
  const options = () => hero.get<CompositionOptions>("/composition-options");

  it("offers what comes later, and what can be added", async () => {
    const later = await publish(withLuck(), "1.1.0");
    expect(await options()).toMatchObject({
      current: { systemVersion: { versionId: base.versionId, semanticVersion: "1.0.0" }, extensions: [] },
      revertTo: null,
      systemUpgrades: [{ versionId: later }],
      available: [
        { extensionId: extension.extensionId, version: { versionId: extension.versionId }, upgrades: [] },
      ],
    });
    await db.pool.query("UPDATE systems SET access = 'private' WHERE id = ANY($1)", [
      [systemId, extension.extensionId],
    ]);
    expect(await options()).toMatchObject({ systemUpgrades: [], available: [] });
    expect((await bob.call("GET", `${hero.path}/composition-options`)).status).toBe(404);
  });

  it("goes to a later version and back, and says so once", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const checked = (await check(rules(later))).body;
    expect(checked).toMatchObject({
      revision: 1,
      direction: "upgrade",
      change: { kind: "system_upgrade", fromVersionId: base.versionId, toVersionId: later },
      report: { ok: true, addedFields: ["luck"], blockers: [] },
    });
    expect(checked.report).not.toHaveProperty("nextState");
    expect((await hero.sheet()).revision).toBe(1);

    const command = { expectedRevision: 1, ...key() };
    const moved = await move(rules(later), command);
    expect(moved).toMatchObject({ status: 200, body: { characterId: hero.characterId, revision: 2 } });
    expect((await move(rules(later), command)).body).toEqual(moved.body);
    expect((await move(rules(base.versionId), command)).body.error.code).toBe("idempotency_mismatch");
    const sheet = await hero.sheet();
    expect(sheet).toMatchObject({ systemVersionId: later, values: { luck: 3 } });
    expect((await options()).revertTo?.systemVersion.versionId).toBe(base.versionId);

    expect((await check(rules(base.versionId))).body).toMatchObject({
      direction: "revert",
      report: { ok: true, droppedFields: ["luck"] },
    });
    expect((await move(rules(base.versionId))).body).toMatchObject({ revision: 3 });
    expect((await options()).revertTo).toBeNull();
    expect((await hero.sheet()).values).not.toHaveProperty("luck");
    const { events } = await hero.get<CharacterActivity>("/activity");
    expect(events.slice(0, 2)).toMatchObject([
      { kind: "system_version_reverted", payload: { direction: "revert", droppedFields: ["luck"] } },
      { kind: "system_version_upgraded", payload: { addedFields: ["luck"], updatedEntries: 0 } },
    ]);
  });

  it("adds and removes an extension, one step at a time", async () => {
    const later = await publish(withLuck(), "1.1.0");
    expect((await move(rules(later, extension))).status).toBe(400);
    expect((await move(rules(base.versionId, extension, extension))).status).toBe(400);
    expect((await move(rules(base.versionId))).status).toBe(422);
    expect((await move(rules(base.versionId, extension))).body).toMatchObject({ revision: 2 });
    const { current, available, revertTo } = await options();
    expect(current.extensions).toMatchObject([{ extensionId: extension.extensionId, name: "Test rules" }]);
    expect([available, revertTo?.extensions]).toEqual([[], []]);
    expect(await hero.sheet()).toMatchObject({ extensions: [extension] });
    await move(rules(later, extension));
    // An extension that is closed by now can be left, and got back by whoever just left it.
    await db.pool.query("UPDATE systems SET access = 'private' WHERE id = $1", [extension.extensionId]);
    expect((await move(rules(later))).body).toMatchObject({ revision: 4 });
    expect((await move(rules(later, extension))).body).toMatchObject({ revision: 5 });
    expect((await move(rules(later))).body).toMatchObject({ revision: 6 });
    expect((await hero.get<CharacterActivity>("/activity")).events.map(({ kind }) => kind)).toEqual([
      "extension_removed",
      "system_version_reverted",
      "extension_removed",
      "system_version_upgraded",
      "extension_added",
      "character_created",
    ]);
  });

  it("refuses what the person may not use, and what the character does not fit", async () => {
    const closed = await insertSystem(db.pool, { ownerId: bob.userId, baseSystemId: systemId });
    const pack = compiledExtension(closed, base);
    await insertVersion(db.pool, closed, pack, { baseVersionId: base.versionId });
    const target = rules(base.versionId, { extensionId: closed, versionId: pack.versionId });
    expect((await check(target)).status).toBe(404);
    expect((await move(target)).status).toBe(409);
    expect((await check(target, bob)).status).toBe(404);
    expect((await move(target, { expectedRevision: 1 }, bob)).status).toBe(404);

    await hero.send("POST", "/fields/ability/set", { value: 12 });
    const other = await publish(forTheStrong(), "2.0.0");
    const checked = (await check(rules(other))).body;
    expect(checked.report.ok).toBe(false);
    expect(checked.report.blockers.length).toBeGreaterThan(0);
    const refused = await move(rules(other));
    expect(refused).toMatchObject({ status: 409, body: { error: { code: "conflict" } } });
    expect((await move(rules(other), { expectedRevision: 1 })).body.error.details).toEqual({
      latestRevision: 2,
    });
    expect((await hero.sheet()).systemVersionId).toBe(base.versionId);
  });

  it("keeps the versions a character is on or can go back to from being deleted", async () => {
    const remove = (id: string) => author.call<Failure>("DELETE", `/systems/${id}`);
    const later = await publish(withLuck(), "1.1.0");
    await move(rules(base.versionId, extension));
    expect((await remove(extension.extensionId)).status).toBe(409);
    await move(rules(later, extension));
    await move(rules(later));
    expect((await remove(extension.extensionId)).status).toBe(409);
    const latest = await publish(withLuck(), "1.2.0");
    await move(rules(latest));
    expect((await remove(extension.extensionId)).status).toBe(200);
  });

  it("lets a move and an edit at the same revision through only once", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const replies = await Promise.all([
      move(rules(later), { expectedRevision: 1 }),
      hero.send<CharacterMutation>("POST", "/fields/ability/set", { value: 12, expectedRevision: 1 }),
    ]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("never rolls by the rules the character has left", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const replies = await Promise.all([
      move(rules(later), { expectedRevision: 1 }),
      ...[1, 2, 3].map(() => hero.send("POST", "/actions/check", { expectedRevision: 1 })),
    ]);
    expect(replies[0]?.status).toBe(200);
    for (const { status } of replies.slice(1)) expect([200, 409]).toContain(status);
  });
});
