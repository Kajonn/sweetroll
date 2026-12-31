import type { ExtensionWorkspace } from "@sweetroll/contracts";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { ExtensionDocumentV1 } from "@sweetroll/rules/package";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { compiledPackage, insertSystem, insertVersion } from "../../testing/systems.ts";

type Failure = {
  error: { code: string; details?: { latestRevision?: number; diagnostics?: { code: string }[] } };
};
type Version = { versionId: string; semanticVersion: string; builtAgainstVersionId: string };
type Listed = { extensions: { extensionId: string; owned: boolean; latestVersion: Version | null }[] };

const pack = (...items: string[]): ExtensionDocumentV1 => ({
  schemaVersion: "2.0",
  metadata: { name: "Frost pack", description: "", language: "en" },
  expressions: [],
  templates: items.map((id) => ({ id, kind: "item", label: id, fields: [], grantedActions: [] })),
});

describe.skipIf(!hasTestDatabase)("extensions", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let ada: TestClient;
  let bob: TestClient;
  let systemId: string;
  let baseVersionId: string;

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
    systemId = await insertSystem(db.pool, { ownerId: ada.userId, access: "link" });
    baseVersionId = await insertVersion(db.pool, systemId, compiledPackage(systemId));
  });

  const start = (client = ada, more: object = {}) =>
    client.call<ExtensionWorkspace & Failure>("POST", `/systems/${systemId}/extensions`, {
      baseVersionId,
      name: "Frost pack",
      ...key(),
      ...more,
    });
  const save = (id: string, document: unknown, expectedRevision: number, more = {}, client = ada) =>
    client.call<ExtensionWorkspace & Failure>("PUT", `/extensions/${id}/draft`, {
      document,
      expectedRevision,
      ...more,
    });
  const publish = (id: string, expectedRevision: number, semanticVersion: string, more = {}) =>
    ada.call<Version & Failure>("POST", `/extensions/${id}/publish`, {
      expectedRevision,
      semanticVersion,
      ...key(),
      ...more,
    });
  async function drafted(...items: string[]): Promise<string> {
    const { extensionId } = (await start()).body.extension;
    expect((await save(extensionId, pack(...items), 1)).body.assessment.ok).toBe(true);
    return extensionId;
  }
  const list = async (client: TestClient) =>
    (await client.call<Listed>("GET", `/systems/${systemId}/extensions`)).body.extensions;

  it("starts empty on a version the person may use, once per key", async () => {
    const command = key();
    const { status, body } = await start(bob, command);
    expect(status).toBe(201);
    expect(body).toMatchObject({
      extension: { baseSystemId: systemId, name: "Frost pack", access: "private", owned: true },
      draft: { revision: 1, baseVersionId, updatedBy: bob.userId, document: { templates: [] } },
      versions: [],
      assessment: { ok: true },
    });
    expect((await start(bob, command)).body).toEqual(body);
    expect((await bob.call("GET", `/extensions/${body.extension.extensionId}`)).body).toEqual(body);

    await ada.call("PATCH", `/system-versions/${baseVersionId}`, { lifecycle: "deprecated" });
    expect((await start()).status).toBe(404);
    await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "private" });
    expect((await start(bob)).status).toBe(404);
  });

  it("checks a draft against its base version and moves it to another", async () => {
    const id = await drafted("frost_cloak");
    const broken = {
      ...pack("frost_cloak"),
      expressions: [
        { id: "chill", source: "fields.nowhere", context: "roll", resultType: "number", fallback: 0 },
      ],
    };
    const saved = await save(id, broken, 2);
    expect([saved.status, saved.body.assessment.ok]).toEqual([200, false]);
    expect((await save(id, { templates: "none" }, 3)).status).toBe(422);
    const stale = await save(id, pack(), 1);
    expect([stale.status, stale.body.error.details?.latestRevision]).toEqual([409, 3]);

    const later = await insertVersion(db.pool, systemId, compiledPackage(systemId, d20Document, "1.1.0"));
    const other = await insertSystem(db.pool, { ownerId: ada.userId });
    const foreign = await insertVersion(db.pool, other, compiledPackage(other));
    expect((await save(id, pack("frost_cloak"), 3, { baseVersionId: foreign })).status).toBe(400);
    const moved = await save(id, pack("frost_cloak"), 3, { baseVersionId: later });
    expect(moved.body).toMatchObject({
      draft: { revision: 4, baseVersionId: later },
      assessment: { ok: true },
    });

    // The base may be withdrawn while the draft is being written.
    await ada.call("PATCH", `/system-versions/${later}`, { lifecycle: "deprecated" });
    expect((await ada.call("POST", `/extensions/${id}/preview`)).status).toBe(409);
    expect((await publish(id, 4, "1.0.0")).status).toBe(409);
    expect((await ada.call<ExtensionWorkspace>("GET", `/extensions/${id}`)).body.assessment.ok).toBe(true);
  });

  it("publishes versions that name their base, under the rules for breaking changes", async () => {
    const id = await drafted("frost_cloak", "frost_horn");
    const preview = await ada.call<{ warnings: { code: string }[] }>("POST", `/extensions/${id}/preview`);
    expect(preview.body).toMatchObject({ baseVersionId, package: { extensionId: id } });
    // The base version has nowhere to put an item.
    expect(preview.body.warnings.map(({ code }) => code)).toContain("template_kind_unplaceable");
    const command = key();
    const first = await publish(id, 2, "1.0.0", command);
    expect(first.body).toMatchObject({
      extensionId: id,
      builtAgainstVersionId: baseVersionId,
      package: { extensionId: id, semanticVersion: "1.0.0" },
    });
    await save(id, pack("frost_cloak"), 2);
    expect((await publish(id, 2, "1.0.0", command)).body).toEqual(first.body);
    const refused = await publish(id, 3, "2.0.0");
    expect([refused.status, refused.body.error.details?.diagnostics?.[0]?.code]).toEqual([
      422,
      "template_removed",
    ]);
    expect((await publish(id, 3, "2.0.0", { acknowledgeBreaking: true })).status).toBe(201);
    const { versions } = (await ada.call<ExtensionWorkspace>("GET", `/extensions/${id}`)).body;
    expect(versions.map(({ semanticVersion }) => semanticVersion)).toEqual(["2.0.0", "1.0.0"]);
  });

  it("lists the person's own and the public ones, each with its latest usable version", async () => {
    const id = await drafted("frost_cloak");
    await publish(id, 2, "1.0.0");
    const { versionId } = (await publish(id, 2, "1.1.0")).body;
    const own = (await start(bob)).body.extension.extensionId;
    expect(await list(ada)).toMatchObject([
      { extensionId: id, owned: true, latestVersion: { semanticVersion: "1.1.0" } },
    ]);
    expect(await list(bob)).toMatchObject([{ extensionId: own, owned: true, latestVersion: null }]);

    await ada.call("PUT", `/systems/${id}/sharing`, { access: "public" });
    await ada.call("PATCH", `/system-versions/${versionId}`, { lifecycle: "deprecated" });
    expect(await list(bob)).toMatchObject([
      { extensionId: own },
      { extensionId: id, owned: false, latestVersion: { semanticVersion: "1.0.0" } },
    ]);
    await ada.call("PATCH", `/systems/${id}`, { lifecycle: "archived" });
    expect((await list(bob)).map(({ extensionId }) => extensionId)).toEqual([own]);
    await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "private" });
    expect((await bob.call("GET", `/systems/${systemId}/extensions`)).status).toBe(404);
  });

  it("is not a system, and a system is not an extension", async () => {
    const id = await drafted("frost_cloak");
    const { versionId } = (await publish(id, 2, "1.0.0")).body;
    const document = { document: d20Document, expectedRevision: 2 };
    expect((await ada.call("GET", `/systems/${id}`)).status).toBe(404);
    expect((await ada.call("PUT", `/systems/${id}/draft`, document)).status).toBe(404);
    expect((await ada.call("GET", `/systems/${id}/versions`)).status).toBe(404);
    expect((await ada.call("GET", `/system-versions/${versionId}`)).status).toBe(404);
    expect((await ada.call("GET", `/system-versions/${versionId}/export`)).status).toBe(404);
    expect((await ada.call("GET", `/system-versions/${versionId}/reference-data`)).status).toBe(404);
    const clone = { source: { kind: "clone", versionId }, ...key() };
    expect((await ada.call("POST", "/systems", clone)).status).toBe(404);
    expect((await start(ada, { baseVersionId: versionId })).status).toBe(404);
    expect((await ada.call("GET", `/extensions/${systemId}`)).status).toBe(404);
  });

  it("belongs to its author alone", async () => {
    const id = await drafted("frost_cloak");
    await ada.call("PUT", `/systems/${id}/sharing`, { access: "public" });
    expect((await bob.call("GET", `/extensions/${id}`)).status).toBe(404);
    expect((await save(id, pack(), 2, {}, bob)).status).toBe(404);
    expect((await bob.call("POST", `/extensions/${id}/preview`)).status).toBe(404);
    expect((await bob.call("DELETE", `/systems/${id}`)).status).toBe(404);
  });
});
