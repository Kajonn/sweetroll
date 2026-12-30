import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ImageState, Publication, Workspace } from "@sweetroll/contracts";
import { d20Document } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createAssetStore } from "../../kernel/asset-store.ts";
import { createAssetFiles } from "../../platform/asset-files.ts";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";

type Failure = { error: { code: string; details?: { diagnostics?: { code: string; path: string }[] } } };

const item = (id: string) => ({ id, kind: "item" as const, label: id, fields: [], grantedActions: [] });
const document = { ...d20Document, templates: [item("lamp"), item("rope")] };

describe.skipIf(!hasTestDatabase)("item art", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let directory: string;
  let verdict: () => Promise<"clean" | "infected">;
  let ada: TestClient;
  let bob: TestClient;
  let systemId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    directory = await mkdtemp(join(tmpdir(), "sweetroll-art-"));
    const assets = createAssetStore({
      pool: db.pool,
      files: createAssetFiles(directory),
      scan: () => verdict(),
      quota: { maxBytes: 100 * 1024 * 1024, maxCount: 3 },
    });
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets }));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
    if (directory) await rm(directory, { recursive: true, force: true });
  });
  beforeEach(async () => {
    verdict = async () => "clean";
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
    const { body } = await ada.call<Workspace>("POST", "/systems", { name: "Art", ...key() });
    systemId = body.system.systemId;
    await save(document, 1);
  });

  const picture = (color: string) =>
    sharp({ create: { width: 40, height: 30, channels: 3, background: color } })
      .png()
      .toBuffer();
  const save = (draft: unknown, expectedRevision: number, client = ada, id = systemId) =>
    client.call<Workspace & Failure>("PUT", `/systems/${id}/draft`, { document: draft, expectedRevision });
  const art = (templateId: string) => `/systems/${systemId}/templates/${templateId}/image`;
  async function upload(templateId: string, expectedRevision: number, more: object = {}) {
    const dataBase64 = (await picture("red")).toString("base64");
    const body = { description: " A lamp ", contentType: "image/png", dataBase64, expectedRevision };
    return ada.call<ImageState & Failure>("PUT", art(templateId), { ...body, ...key(), ...more });
  }
  const publish = async (expectedRevision: number, semanticVersion: string) =>
    (
      await ada.call<Publication>("POST", `/systems/${systemId}/publish`, {
        expectedRevision,
        semanticVersion,
        ...key(),
      })
    ).body.versionId;
  /** How many images the person has, in the database. */
  const kept = async (client = ada) => {
    const { rows } = await db.pool.query("SELECT 1 FROM assets WHERE owner_id = $1", [client.userId]);
    return rows.length;
  };

  it("uploads, shows and downloads the art of a draft", async () => {
    expect((await ada.call("GET", art("lamp"))).body).toEqual({ revision: 2, image: null });
    const { status, body } = await upload("lamp", 2);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      revision: 3,
      image: { description: "A lamp", contentType: "image/png", width: 40, height: 30 },
    });
    expect((await ada.call("GET", art("lamp"))).body).toEqual(body);
    const workspace = (await ada.call<Workspace>("GET", `/systems/${systemId}`)).body;
    expect(workspace.draft?.document.templates[0]?.image).toEqual(body.image);

    const file = `${art("lamp")}/${body.image?.fileId}`;
    const image = await ada.call("GET", file);
    expect(image.bytes).toHaveLength(body.image?.sizeBytes ?? 0);
    expect(image.headers).toMatchObject({
      "content-type": "image/png",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    });
    expect((await ada.call("GET", `${file}/thumbnail`)).headers["content-type"]).toBe("image/webp");
    for (const wrong of [`${art("rope")}/${body.image?.fileId}`, `${art("lamp")}/${randomUUID()}`]) {
      expect((await ada.call("GET", wrong)).status).toBe(404);
    }
    expect((await bob.call("GET", file)).status).toBe(404);
    expect((await bob.call("GET", art("lamp"))).status).toBe(404);
  });

  it("keeps a published version's art when the draft's is replaced and removed", async () => {
    const first = (await upload("lamp", 2)).body.image;
    const versionId = await publish(3, "1.0.0");
    const versionFile = `/system-versions/${versionId}/templates/lamp/image/${first?.fileId}`;
    const second = (await upload("lamp", 3)).body.image;
    expect(second?.fileId).not.toBe(first?.fileId);
    expect((await ada.call("GET", `${art("lamp")}/${first?.fileId}`)).status).toBe(404);
    expect(await kept()).toBe(2);

    const removed = await ada.call("DELETE", art("lamp"), { expectedRevision: 4, ...key() });
    expect(removed.body).toEqual({ revision: 5, image: null });
    expect(await kept()).toBe(1);
    expect((await ada.call("GET", versionFile)).status).toBe(200);
    expect((await bob.call("GET", versionFile)).status).toBe(404);
    await ada.call("PUT", `/systems/${systemId}/sharing`, { access: "link" });
    expect((await bob.call("GET", `${versionFile}/thumbnail`)).status).toBe(200);

    await ada.call("DELETE", `/systems/${systemId}`);
    expect(await kept()).toBe(0);
  });

  it("answers a retry as before until the draft changes, and stores nothing twice", async () => {
    const keyed = key();
    const first = await upload("lamp", 2, keyed);
    const again = await upload("lamp", 2, keyed);
    expect([again.body, again.headers["idempotent-replay"]]).toEqual([first.body, "true"]);
    expect((await upload("lamp", 2, { ...keyed, description: "Another" })).body.error.code).toBe(
      "idempotency_mismatch",
    );
    expect(await kept()).toBe(1);
    await save(document, 3);
    expect((await upload("lamp", 2, keyed)).status).toBe(409);
  });

  it("refuses a bad upload and keeps none of it", async () => {
    expect((await upload("nothing", 2)).status).toBe(404);
    expect((await upload("lamp", 1)).status).toBe(409);
    expect((await upload("lamp", 2, { description: "   " })).status).toBe(400);
    expect((await upload("lamp", 2, { dataBase64: "not base64" })).status).toBe(400);
    expect((await upload("lamp", 2, { contentType: "image/jpeg" })).status).toBe(422);
    verdict = async () => "infected";
    expect((await upload("lamp", 2)).status).toBe(422);
    verdict = async () => {
      throw new Error("down");
    };
    const unavailable = await upload("lamp", 2);
    expect([unavailable.status, unavailable.body.error.code]).toEqual([503, "temporarily_unavailable"]);
    expect(unavailable.headers["retry-after"]).toBeDefined();
    verdict = async () => "clean";
    await ada.call("PATCH", `/systems/${systemId}`, { lifecycle: "archived" });
    expect((await upload("lamp", 2)).status).toBe(409);
    expect(await kept()).toBe(0);
  });

  it("lets one of two uploads for a revision win and drops the other", async () => {
    const replies = await Promise.all([upload("lamp", 2), upload("rope", 2)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await kept()).toBe(1);
  });

  it("counts a published image against the quota, and one that was replaced no longer", async () => {
    let revision = 2;
    for (const version of ["1.0.0", "1.1.0"]) {
      expect((await upload("lamp", revision)).status).toBe(200);
      revision += 1;
      await publish(revision, version);
    }
    // Two published images, and then a third that each upload replaces.
    expect((await upload("lamp", revision)).status).toBe(200);
    const refused = await upload("lamp", revision + 1);
    expect([refused.status, refused.body.error.code]).toEqual([413, "too_large"]);
    await ada.call("DELETE", art("lamp"), { expectedRevision: revision + 1, ...key() });
    expect((await upload("lamp", revision + 2)).status).toBe(200);
  });

  describe("in a saved document", () => {
    it("moves with the document, and what it no longer shows is deleted", async () => {
      const { image } = (await upload("lamp", 2)).body;
      const moved = { ...document, templates: [item("lamp"), { ...item("rope"), image }] };
      expect((await save(moved, 3)).status).toBe(200);
      expect((await ada.call("GET", `${art("rope")}/${image?.fileId}`)).status).toBe(200);
      expect(await kept()).toBe(1);
      expect((await save(document, 4)).status).toBe(200);
      expect(await kept()).toBe(0);
    });

    it("must be the person's own and described as it is stored", async () => {
      const { image } = (await upload("lamp", 2)).body;
      const using = (descriptor: object) => ({
        ...document,
        templates: [item("lamp"), { ...item("rope"), image: descriptor }],
      });
      for (const wrong of [{ fileId: randomUUID() }, { width: 41 }, { checksum: "0".repeat(64) }]) {
        const { status, body } = await save(using({ ...image, ...wrong }), 3);
        expect(status).toBe(422);
        expect(body.error.details?.diagnostics).toEqual([
          expect.objectContaining({ code: "unavailable_image", path: "/templates/1/image" }),
        ]);
      }
      const theirs = (await bob.call<Workspace>("POST", "/systems", { name: "Copy", ...key() })).body;
      expect((await save(using(image ?? {}), 1, bob, theirs.system.systemId)).status).toBe(422);
    });
  });

  it("travels with an export; the importer gets a copy that is checked again", async () => {
    const { image } = (await upload("lamp", 2)).body;
    const versionId = await publish(3, "1.0.0");
    const exported = (
      await ada.call<{ images: { dataBase64: string; fileId: string }[] }>(
        "GET",
        `/system-versions/${versionId}/export`,
      )
    ).body;
    expect(exported.images).toHaveLength(1);
    const importing = (content: object) =>
      bob.call<Workspace & Failure>("POST", "/systems", {
        source: { kind: "import", content: JSON.stringify(content) },
        ...key(),
      });

    const imported = await importing(exported);
    expect(imported.status).toBe(201);
    const copy = imported.body.draft?.document.templates[0]?.image;
    expect(copy).toMatchObject({ description: "A lamp", width: 40, height: 30 });
    expect(copy?.fileId).not.toBe(image?.fileId);
    expect(await kept(bob)).toBe(1);

    const other = { ...exported.images[0], dataBase64: (await picture("blue")).toString("base64") };
    const extra = { ...exported.images[0], fileId: randomUUID() };
    for (const images of [undefined, [], [other], [exported.images[0], extra]]) {
      expect((await importing({ ...exported, images })).status).toBe(422);
    }
    verdict = async () => "infected";
    expect((await importing(exported)).status).toBe(422);
    expect(await kept(bob)).toBe(1);
  });

  it("is shared by a clone, and stays while either system shows it", async () => {
    const { image } = (await upload("lamp", 2)).body;
    const versionId = await publish(3, "1.0.0");
    const clone = await ada.call<Workspace>("POST", "/systems", {
      source: { kind: "clone", versionId },
      ...key(),
    });
    expect(clone.body.draft?.document.templates[0]?.image).toEqual(image);
    await ada.call("DELETE", `/systems/${systemId}`);
    const file = `/systems/${clone.body.system.systemId}/templates/lamp/image/${image?.fileId}`;
    expect((await ada.call("GET", file)).status).toBe(200);
    await ada.call("DELETE", `/systems/${clone.body.system.systemId}`);
    expect(await kept()).toBe(0);
    expect(await readdir(directory)).not.toContain(image?.fileId);
  });
});
