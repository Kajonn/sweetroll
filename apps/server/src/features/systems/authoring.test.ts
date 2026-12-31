import { randomUUID } from "node:crypto";
import type { Publication, Workspace } from "@sweetroll/contracts";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import { calculatePackageChecksum } from "@sweetroll/rules/authoring";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { withinOneMinute } from "../../testing/clock.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { seedStarterTemplates } from "./starter-templates.ts";

type Failure = {
  error: {
    code: string;
    message: string;
    details?: { latestRevision?: number; diagnostics?: { code: string; path: string }[] };
  };
};

describe.skipIf(!hasTestDatabase)("authoring a system", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let ada: TestClient;
  let bob: TestClient;

  beforeAll(async () => {
    db = await createTestDatabase();
    await seedStarterTemplates(db.pool);
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
  });

  async function create(client = ada, name = "Wayfarer"): Promise<Workspace> {
    const { status, body } = await client.call<Workspace>("POST", "/systems", { name, ...key() });
    expect(status).toBe(201);
    return body;
  }
  const save = <T = Workspace>(systemId: string, document: unknown, expectedRevision: number, more = {}) =>
    ada.call<T>("PUT", `/systems/${systemId}/draft`, { document, expectedRevision, ...more });
  const publish = <T = Publication>(
    systemId: string,
    expectedRevision: number,
    semanticVersion: string,
    more = {},
  ) =>
    ada.call<T>("POST", `/systems/${systemId}/publish`, {
      expectedRevision,
      semanticVersion,
      ...key(),
      ...more,
    });
  /** A system whose draft at revision 2 is the d20 document. */
  async function drafted(): Promise<string> {
    const { system } = await create();
    expect((await save(system.systemId, d20Document, 1)).body.assessment.valid).toBe(true);
    return system.systemId;
  }
  const audit = async (systemId: string) => {
    const { rows } = await db.pool.query<{ kind: string }>(
      "SELECT kind FROM audit_log WHERE scope_id = $1 ORDER BY occurred_at, id",
      [systemId],
    );
    return rows.map(({ kind }) => kind);
  };

  const withFormula = (source: string): SystemDocumentV1 => ({
    ...d20Document,
    expressions: d20Document.expressions.map((expression, index) =>
      index === 0 ? { ...expression, source } : expression,
    ),
  });
  /** The document with one more item; taking it away again is a breaking change. */
  const withExtraItem: SystemDocumentV1 = {
    ...d20Document,
    templates: [
      ...d20Document.templates,
      { id: "extra_rope", kind: "item", label: "Rope", fields: [], grantedActions: [] },
    ],
  };

  describe("creating", () => {
    it("starts blank, private and at revision 1, and records who did it", async () => {
      const { system, draft, versions, assessment } = await create();
      expect(system).toMatchObject({ name: "Wayfarer", access: "private", lifecycle: "active" });
      expect(draft).toMatchObject({ revision: 1, document: { metadata: { name: "Wayfarer" } } });
      expect([versions, assessment]).toEqual([[], { valid: true, diagnostics: [] }]);
      expect((await ada.call("GET", `/systems/${system.systemId}`)).body).toEqual({
        system,
        draft,
        versions,
        assessment,
      });
      expect(await audit(system.systemId)).toEqual(["system_created"]);
    });

    it("answers a retry with the same system, until that system is gone", async () => {
      const command = { name: "Once", ...key() };
      const first = await ada.call<Workspace>("POST", "/systems", command);
      const again = await ada.call<Workspace>("POST", "/systems", command);
      expect(again.body).toEqual(first.body);
      expect(again.headers["idempotent-replay"]).toBe("true");
      expect((await ada.call("POST", "/systems", { ...command, name: "Twice" })).status).toBe(409);
      // Someone else may use the same key.
      expect((await bob.call("POST", "/systems", command)).status).toBe(201);
      await ada.call("DELETE", `/systems/${first.body.system.systemId}`);
      expect((await ada.call("POST", "/systems", command)).status).toBe(404);
    });

    it("clones an own version or a starter template, and nothing else", async () => {
      const systemId = await drafted();
      const { versionId } = (await publish(systemId, 2, "1.0.0")).body;
      const clone = (client: TestClient, id: string) =>
        client.call<Workspace>("POST", "/systems", { source: { kind: "clone", versionId: id }, ...key() });

      await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "public" });
      expect((await clone(bob, versionId)).status).toBe(404);
      const own = (await clone(ada, versionId)).body;
      expect(own.system).toMatchObject({ name: d20Document.metadata.name, access: "private" });
      expect(own.draft).toMatchObject({ revision: 1, document: d20Document });
      const { templates } = (await bob.call<{ templates: { versionId: string }[] }>("GET", "/templates"))
        .body;
      expect((await clone(bob, templates[0]!.versionId)).status).toBe(201);
      expect((await clone(bob, randomUUID())).status).toBe(404);
    });

    it("reads what a version was made from, for its owner only", async () => {
      const systemId = await drafted();
      const { versionId } = (await publish(systemId, 2, "1.0.0")).body;
      const read = () => ada.call("GET", `/system-versions/${versionId}`);
      expect((await read()).body).toMatchObject({ systemId, versionId, document: d20Document });
      await ada.call("PATCH", `/system-versions/${versionId}`, { lifecycle: "deprecated" });
      expect((await read()).body).toMatchObject({ lifecycle: "deprecated", document: d20Document });
      await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "public" });
      expect((await bob.call("GET", `/system-versions/${versionId}`)).status).toBe(404);
      expect((await ada.call("GET", `/system-versions/${randomUUID()}`)).status).toBe(404);
    });

    it("imports an export, and trusts nothing in it", async () => {
      const systemId = await drafted();
      const { versionId } = (await publish(systemId, 2, "1.0.0")).body;
      const exported = (await ada.call("GET", `/system-versions/${versionId}/export`)).body;
      const text = JSON.stringify(exported);
      expect(text).not.toContain(ada.userId);
      expect((await bob.call("GET", `/system-versions/${versionId}/export`)).status).toBe(404);

      const importing = (content: string) =>
        bob.call<Workspace & Failure>("POST", "/systems", { source: { kind: "import", content }, ...key() });
      const imported = (await importing(text)).body;
      expect(imported.draft?.document).toEqual(d20Document);
      const again = await bob.call<Publication>("POST", `/systems/${imported.system.systemId}/publish`, {
        expectedRevision: 1,
        semanticVersion: "1.0.0",
        ...key(),
      });
      expect(again.status).toBe(201);

      const renamed = JSON.parse(text);
      renamed.package.name = "Changed";
      expect((await importing(JSON.stringify(renamed))).status).toBe(422);
      // With a checksum that fits, the content still has to be valid.
      renamed.package.expressions[0].ast = { kind: "field", fieldId: "nowhere" };
      renamed.package.integrity.checksum = calculatePackageChecksum(renamed.package);
      const refused = await importing(JSON.stringify(renamed));
      expect(refused.status).toBe(422);
      expect(refused.body.error.details?.diagnostics?.length).toBeGreaterThan(0);
      expect((await importing("not json")).status).toBe(422);
    });
  });

  describe("saving", () => {
    it("saves formulas that are wrong, says where, and refuses to preview or publish them", async () => {
      const systemId = await drafted();
      const saved = (await save(systemId, withFormula("fields.nowhere + 1"), 2)).body;
      expect(saved.draft?.revision).toBe(3);
      expect(saved.assessment.valid).toBe(false);
      expect(saved.assessment.diagnostics[0]?.path).toBe("/expressions/0/source");
      const preview = await ada.call<Failure>("POST", `/systems/${systemId}/preview`);
      const published = await publish<Failure>(systemId, 3, "1.0.0");
      for (const { status, body } of [preview, published]) {
        expect([status, body.error.code]).toEqual([422, "unprocessable"]);
        expect(body.error.details?.diagnostics).toEqual(saved.assessment.diagnostics);
      }
    });

    it.each([
      ["another shape", { ...d20Document, entities: "none" }],
      ["an unknown property", { ...d20Document, extra: 1 }],
      ["a duplicate ID", { ...d20Document, actions: [...d20Document.actions, d20Document.actions[0]] }],
    ])("refuses %s and keeps the draft", async (_name, document) => {
      const systemId = await drafted();
      const refused = await save<Failure>(systemId, document, 2);
      expect([refused.status, refused.body.error.code]).toEqual([422, "unprocessable"]);
      expect(refused.body.error.details?.diagnostics?.length).toBeGreaterThan(0);
      expect((await ada.call<Workspace>("GET", `/systems/${systemId}`)).body.draft?.revision).toBe(2);
    });

    it.each([
      ["a NUL", "a\u0000b"],
      ["half a surrogate pair", "a\ud800b"],
    ])("refuses text with %s, which cannot be stored", async (_name, description) => {
      const systemId = await drafted();
      const document = { ...d20Document, metadata: { ...d20Document.metadata, description } };
      expect((await save(systemId, document, 2)).status).toBe(400);
      expect((await ada.call("POST", "/systems", { name: description, ...key() })).status).toBe(400);

      const { versionId } = (await publish(systemId, 2, "1.0.0")).body;
      const exported = (await ada.call<{ package: never }>("GET", `/system-versions/${versionId}/export`))
        .body;
      const pkg = { ...(exported.package as object), description };
      const integrity = { checksum: calculatePackageChecksum(pkg as never) };
      const content = JSON.stringify({ ...exported, package: { ...pkg, integrity } });
      const imported = await ada.call("POST", "/systems", { source: { kind: "import", content }, ...key() });
      expect(imported.status).toBe(422);
    });

    it("tells a stale editor the latest revision before it looks at the document", async () => {
      const systemId = await drafted();
      const stale = await save<Failure>(systemId, { entities: "none" }, 1);
      expect(stale.status).toBe(409);
      expect(stale.body.error.details).toEqual({ latestRevision: 2 });
      const missing = { document: d20Document, expectedRevision: null };
      for (const command of [missing, { ...missing, ...key() }]) {
        expect((await ada.call("PUT", `/systems/${systemId}/draft`, command)).status).toBe(409);
      }
    });

    it("repeats a save with a key, and stops a retry without one", async () => {
      const systemId = await drafted();
      const keyed = key();
      const first = await save(systemId, withFormula("1 + 1"), 2, keyed);
      const again = await save(systemId, withFormula("1 + 1"), 2, keyed);
      expect(again.body).toEqual(first.body);
      expect(again.headers["idempotent-replay"]).toBe("true");
      expect((await save<Failure>(systemId, d20Document, 2, keyed)).body.error.code).toBe(
        "idempotency_mismatch",
      );
      expect((await save(systemId, withFormula("1 + 1"), 2)).status).toBe(409);
    });

    it("lets one of two editors win", async () => {
      const systemId = await drafted();
      const replies = await Promise.all(
        ["1", "2", "3"].map((source) => save(systemId, withFormula(source), 2)),
      );
      expect(replies.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    });

    it("names the system after its document, but never leaves it without a name", async () => {
      const systemId = await drafted();
      const named = (name: string) => ({ ...d20Document, metadata: { ...d20Document.metadata, name } });
      expect((await save(systemId, named("Renamed"), 2)).body.system.name).toBe("Renamed");
      expect((await save(systemId, named("  "), 3)).body.system.name).toBe("Renamed");
    });

    it("hides the draft from everyone else", async () => {
      const systemId = await drafted();
      await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "public" });
      expect((await bob.call("GET", `/systems/${systemId}`)).status).toBe(404);
      const body = { document: d20Document, expectedRevision: 2 };
      expect((await bob.call("PUT", `/systems/${systemId}/draft`, body)).status).toBe(404);
      expect((await bob.call("POST", `/systems/${systemId}/preview`)).status).toBe(404);
    });

    it("checks a document without saving it, on a budget of its own", async () => {
      const limited = await buildTestApi(db.pool);
      const eve = await clientFor(limited.app, "eve");
      await withinOneMinute();
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 13; attempt += 1) {
        const { status, body } = await eve.call<{ valid: boolean }>("POST", "/systems/validate", {
          document: { entities: "none" },
        });
        if (status === 200) expect(body.valid).toBe(false);
        statuses.push(status);
      }
      expect(statuses).toEqual([...Array(12).fill(200), 429]);
      await limited.app.close();
    });
  });

  describe("publishing", () => {
    it("publishes the draft as it is, once per key", async () => {
      const systemId = await drafted();
      const preview = await ada.call<{ sourceRevision: number; package: object }>(
        "POST",
        `/systems/${systemId}/preview`,
      );
      expect(preview.body).toMatchObject({
        sourceRevision: 2,
        package: { systemId, semanticVersion: "0.0.0" },
      });
      const keyed = key();
      const first = await publish(systemId, 2, "1.0.0", { ...keyed, releaseNotes: "First" });
      expect(first.status).toBe(201);
      expect(first.body).toMatchObject({ systemId, semanticVersion: "1.0.0", releaseNotes: "First" });
      // A retry still gets its answer after the draft has moved on.
      await save(systemId, withFormula("1"), 2);
      const again = await publish(systemId, 2, "1.0.0", { ...keyed, releaseNotes: "First" });
      expect([again.body, again.headers["idempotent-replay"]]).toEqual([first.body, "true"]);
      expect(await audit(systemId)).toEqual(["system_created", "version_published"]);
    });

    it("needs the current revision, a new number and a recovered system", async () => {
      const systemId = await drafted();
      const stale = await publish<Failure>(systemId, 1, "1.0.0");
      expect([stale.status, stale.body.error.details]).toEqual([409, { latestRevision: 2 }]);
      expect((await publish(systemId, 2, "1.0.0")).status).toBe(201);
      expect((await publish(systemId, 2, "1.0.0")).status).toBe(409);
      expect((await publish(systemId, 2, "1.0")).status).toBe(400);
      await ada.call("PATCH", `/systems/${systemId}`, { lifecycle: "archived" });
      expect((await publish(systemId, 2, "1.1.0")).status).toBe(409);
      await ada.call("PATCH", `/systems/${systemId}`, { lifecycle: "active" });
      expect((await publish(systemId, 2, "1.1.0")).status).toBe(201);
    });

    it("needs an acknowledgement and a higher major for a breaking change", async () => {
      const systemId = await drafted();
      await save(systemId, withExtraItem, 2);
      expect((await publish(systemId, 3, "1.0.0")).status).toBe(201);
      await save(systemId, d20Document, 3);
      const refused = await publish<Failure>(systemId, 4, "2.0.0");
      expect(refused.status).toBe(422);
      expect(refused.body.error.details?.diagnostics).toContainEqual(
        expect.objectContaining({ code: "template_removed" }),
      );
      const acknowledged = { acknowledgeBreaking: true };
      expect((await publish(systemId, 4, "1.1.0", acknowledged)).status).toBe(422);
      expect((await publish(systemId, 4, "2.0.0", acknowledged)).status).toBe(201);
      const { rows } = await db.pool.query<{ codes: string[] }>(
        `SELECT array(SELECT finding->>'code' FROM jsonb_array_elements(compatibility) finding) AS codes
         FROM system_versions WHERE system_id = $1 AND semantic_version = '2.0.0'`,
        [systemId],
      );
      expect(rows[0]?.codes).toContain("template_removed");
    });

    it("lets one of several concurrent publications win and compares the rest with it again", async () => {
      const systemId = await drafted();
      const attempts = ["1.0.0", "1.1.0", "1.2.0"].map((version) => publish(systemId, 2, version));
      const statuses = (await Promise.all(attempts)).map(({ status }) => status);
      // Whichever was compared with a version that is no longer the latest is refused.
      expect(statuses.filter((status) => status === 201).length).toBeGreaterThan(0);
      expect(statuses.every((status) => status === 201 || status === 409)).toBe(true);
      const { versions } = (
        await ada.call<{ versions: Publication[] }>("GET", `/systems/${systemId}/versions`)
      ).body;
      expect(versions).toHaveLength(statuses.filter((status) => status === 201).length);
    });
  });
});
