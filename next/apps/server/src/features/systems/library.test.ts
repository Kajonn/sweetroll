import type { Publication, System } from "@sweetroll/contracts";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  buildTestApi,
  clientFor,
  GENEROUS_LIMITS,
  issueToken,
  key,
  signIn,
  type TestClient,
} from "../../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { compiledExtension, compiledPackage, insertSystem, insertVersion } from "../../testing/systems.ts";
import { seedStarterTemplates } from "./starter-templates.ts";

const document = {
  ...d20Document,
  referenceData: [
    {
      id: "ranks",
      label: "Ranks",
      records: [
        { id: "novice", label: "Novice", values: { bonus: 1 } },
        { id: "expert", label: "Expert", values: { bonus: 3 } },
      ],
    },
  ],
};

describe.skipIf(!hasTestDatabase)("the library of systems", () => {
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

  async function published(settings: { access?: string; lifecycle?: string } = {}) {
    const systemId = await insertSystem(db.pool, { ownerId: ada.userId, ...settings });
    const pkg = compiledPackage(systemId, document as never);
    return { systemId, versionId: await insertVersion(db.pool, systemId, pkg), pkg };
  }
  const auditOf = async (scopeId: string) => {
    const { rows } = await db.pool.query(
      "SELECT kind, details FROM audit_log WHERE scope_id = $1 ORDER BY id",
      [scopeId],
    );
    return rows;
  };

  it("lists only the person's own systems, newest first, a page at a time", async () => {
    const mine: string[] = [];
    for (const name of ["One", "Two", "Three"]) {
      const { body } = await ada.call<{ system: System }>("POST", "/systems", { name, ...key() });
      mine.unshift(body.system.systemId);
    }
    const foreign = await insertSystem(db.pool, { ownerId: bob.userId, access: "public" });
    const page = async (query: string) =>
      (await ada.call<{ systems: System[]; nextCursor: string | null }>("GET", `/systems${query}`)).body;
    const first = await page("?limit=2");
    expect(first.systems.map(({ systemId }) => systemId)).toEqual(mine.slice(0, 2));
    expect(first.nextCursor).toBe(mine[1]);
    const second = await page(`?limit=2&cursor=${first.nextCursor}`);
    expect(second).toMatchObject({ systems: [{ systemId: mine[2] }], nextCursor: null });
    // Someone else's system as the cursor gives nothing away.
    expect((await page(`?cursor=${foreign}`)).systems).toHaveLength(0);
    expect((await ada.call("GET", "/systems?limit=0")).status).toBe(400);
  });

  it.each([
    ["private", false],
    ["link", true],
    ["public", true],
  ])("lets others read reference data of a %s system: %s", async (access, allowed) => {
    const { versionId } = await published({ access });
    const path = `/system-versions/${versionId}/reference-data`;
    expect((await ada.call("GET", path)).body).toEqual({
      datasets: [{ datasetId: "ranks", label: "Ranks", records: 2 }],
    });
    expect((await ada.call("GET", `${path}/ranks`)).body).toEqual({
      dataset: { datasetId: "ranks", label: "Ranks", records: document.referenceData[0]?.records },
    });
    expect((await ada.call("GET", `${path}/other`)).status).toBe(404);
    for (const each of [path, `${path}/ranks`]) {
      expect((await bob.call("GET", each)).status).toBe(allowed ? 200 : 404);
    }
  });

  it("withdraws a version for new use when it is deprecated or its system archived", async () => {
    const { systemId, versionId } = await published({ access: "link" });
    const read = async (client: TestClient) =>
      (await client.call("GET", `/system-versions/${versionId}/reference-data`)).status;
    await ada.call("PATCH", `/systems/${systemId}`, { lifecycle: "archived" });
    expect([await read(ada), await read(bob)]).toEqual([404, 404]);
    await ada.call("PATCH", `/systems/${systemId}`, { lifecycle: "active" });
    expect(await read(bob)).toBe(200);

    expect(
      (await bob.call("PATCH", `/system-versions/${versionId}`, { lifecycle: "deprecated" })).status,
    ).toBe(404);
    for (const attempt of [1, 2]) {
      const { status, body } = await ada.call<Publication>("PATCH", `/system-versions/${versionId}`, {
        lifecycle: "deprecated",
      });
      expect([attempt, status, body.lifecycle]).toEqual([attempt, 200, "deprecated"]);
    }
    expect([await read(ada), await read(bob)]).toEqual([404, 404]);
    expect((await auditOf(systemId)).map(({ kind }) => kind)).toEqual([
      "system_archived",
      "system_restored",
      "version_deprecated",
    ]);
  });

  it("shares a system, and records only what changed", async () => {
    const { systemId } = await published();
    const share = (client: TestClient, access: string) =>
      client.call("PUT", `/systems/${systemId}/sharing`, { access });
    expect((await bob.call("GET", `/systems/${systemId}/versions`)).status).toBe(404);
    expect((await share(bob, "public")).status).toBe(404);
    expect((await share(ada, "link")).body).toEqual({ systemId, access: "link" });
    expect((await share(ada, "link")).body).toEqual({ systemId, access: "link" });
    expect((await share(ada, "everyone")).status).toBe(400);
    const both = await ada.call("PATCH", `/systems/${systemId}`, {
      lifecycle: "archived",
      access: "private",
    });
    expect(both.body).toEqual({ systemId, lifecycle: "archived", access: "private" });
    expect((await ada.call("PATCH", `/systems/${systemId}`, {})).status).toBe(400);
    expect(await auditOf(systemId)).toEqual([
      { kind: "system_sharing_changed", details: { from: "private", to: "link" } },
      { kind: "system_sharing_changed", details: { from: "link", to: "private" } },
      { kind: "system_archived", details: {} },
    ]);
    // Sharing lets people use versions; the list of versions stays the author's.
    await share(ada, "public");
    expect((await bob.call("GET", `/systems/${systemId}/versions`)).status).toBe(404);
  });

  it("deletes a system that nothing uses and keeps its history", async () => {
    const { systemId, pkg } = await published({ access: "public" });
    const extensionId = await insertSystem(db.pool, { ownerId: bob.userId, baseSystemId: systemId });
    await insertVersion(db.pool, extensionId, compiledExtension(extensionId, pkg), {
      baseVersionId: pkg.versionId,
    });
    expect((await bob.call("DELETE", `/systems/${systemId}`)).status).toBe(404);
    const refused = await ada.call<{ error: { code: string } }>("DELETE", `/systems/${systemId}`);
    expect([refused.status, refused.body.error.code]).toEqual([409, "conflict"]);
    expect((await ada.call("GET", `/systems/${systemId}/versions`)).status).toBe(200);
    expect(await auditOf(systemId)).toEqual([]);

    expect((await bob.call("DELETE", `/systems/${extensionId}`)).body).toEqual({ systemId: extensionId });
    expect((await ada.call("DELETE", `/systems/${systemId}`)).body).toEqual({ systemId });
    expect((await ada.call("DELETE", `/systems/${systemId}`)).status).toBe(404);
    expect(await auditOf(systemId)).toEqual([{ kind: "system_deleted", details: { name: "Test rules" } }]);
  });

  it("needs a scope for each kind of request", async () => {
    const { systemId, versionId } = await published();
    const { cookie } = await signIn(app, "ada-token");
    const authorization = `Bearer ${await issueToken(app, cookie, ["systems:read"])}`;
    const ask = async (method: "GET" | "PATCH", url: string, payload?: object) => {
      const request = {
        method,
        url: `/api/v1${url}`,
        headers: { authorization },
        ...(payload && { payload }),
      };
      const { statusCode, body } = await app.inject(request);
      return [statusCode, JSON.parse(body).error?.details?.scope];
    };
    expect(await ask("GET", "/systems")).toEqual([200, undefined]);
    expect(await ask("PATCH", `/systems/${systemId}`, { lifecycle: "archived" })).toEqual([
      403,
      "systems:write",
    ]);
    expect(await ask("GET", `/system-versions/${versionId}/reference-data`)).toEqual([
      403,
      "characters:read",
    ]);
  });

  it("adds missing starter templates and leaves the others alone", async () => {
    await seedStarterTemplates(db.pool);
    const list = async () =>
      (await bob.call<{ templates: { versionId: string; name: string }[] }>("GET", "/templates")).body
        .templates;
    const templates = await list();
    expect(templates.map(({ name }) => name)).toEqual([
      "Template: d20",
      "Template: PbtA 2d6",
      "Template: d6 success pool",
    ]);
    const [d20, pbta] = templates;
    await db.pool.query(
      "UPDATE systems SET name = 'Kept' WHERE id = (SELECT system_id FROM system_versions WHERE id = $1)",
      [d20?.versionId],
    );
    await db.pool.query(
      "DELETE FROM systems WHERE id = (SELECT system_id FROM system_versions WHERE id = $1)",
      [pbta?.versionId],
    );
    await seedStarterTemplates(db.pool);
    expect((await list()).map(({ name }) => name)).toEqual([
      "Kept",
      "Template: PbtA 2d6",
      "Template: d6 success pool",
    ]);
    // A template belongs to nobody, so nobody can change it.
    expect(
      (await ada.call("PATCH", `/system-versions/${d20?.versionId}`, { lifecycle: "deprecated" })).status,
    ).toBe(404);
    expect((await ada.call("GET", `/system-versions/${d20?.versionId}/reference-data`)).status).toBe(200);
  });
});
