import type { CampaignExport, Media, MediaPage } from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionPrincipal } from "../../kernel/principal.ts";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { publishRules } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { createTestAssets, picture, type TestAssets } from "../../testing/images.ts";
import { exportCampaign } from "./export.ts";

describe.skipIf(!hasTestDatabase)("exports and pictures of a campaign", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let assets: TestAssets;
  let gm: TestClient;
  let table: TestTable;
  let versionId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    assets = await createTestAssets(db.pool);
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets: assets.store }));
    gm = await clientFor(app, "gm");
    ({ versionId } = await publishRules(db.pool, gm));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
    await assets?.remove();
  });
  beforeEach(async () => {
    table = await openTestTable(gm, versionId);
  });

  it("exports all or nothing", async () => {
    const write = () =>
      gm.call("POST", `${table.path}/content`, { title: "The bridge", body: "x".repeat(2000), ...key() });
    await write();
    await write();
    const principal = sessionPrincipal(gm.userId);
    const target = { campaignId: table.campaignId };
    const whole = await exportCampaign(db.pool, principal, target);
    if (!whole.ok) throw new Error(whole.message);
    const { members, content, activity, rolls, templates, proposals }: CampaignExport = whole.result;
    const parts = [members, content, activity, rolls, templates ?? [], proposals ?? []];
    const records = parts.reduce((sum, part) => sum + part.length, 0);
    const bytes = 1024 * 1024;
    const within = (limits: { records: number; bytes: number }) =>
      exportCampaign(db.pool, principal, target, limits);
    expect(await within({ records, bytes })).toMatchObject({ ok: true });
    expect(await within({ records: records - 1, bytes })).toMatchObject({ ok: false, code: "too_large" });
    expect(await within({ records, bytes: 3000 })).toMatchObject({ ok: false, code: "too_large" });
  });

  const upload = async (name: string, more: object = {}) =>
    gm.call<Media>("POST", `${table.path}/images`, {
      name,
      contentType: "image/png",
      dataBase64: (await picture("#335577")).toString("base64"),
      ...key(),
      ...more,
    });
  const images = () => table.get<MediaPage>("/images");

  it("keeps a picture until it is removed, and then nothing of it", async () => {
    const once = key();
    const { status, body: yard } = await upload("Yard", once);
    expect(status).toBe(201);
    expect((await upload("Yard", once)).body).toEqual(yard);
    expect((await images()).images).toEqual([yard]);
    const stored = await assets.kept(gm);
    const remove = (expectedRevision: number, keyed = key()) =>
      gm.call("DELETE", `${table.path}/images/${yard.fileId}`, { expectedRevision, ...keyed });
    expect((await remove(2)).status).toBe(409);
    const request = key();
    const removed = await remove(1, request);
    expect(removed.status).toBe(200);
    expect((await remove(1, request)).body).toEqual(removed.body);
    expect((await remove(1)).status).toBe(404);
    expect((await images()).images).toEqual([]);
    expect(await assets.kept(gm)).toBe(stored - 1);
  });

  it("stores nothing for a campaign that is archived", async () => {
    const { body: yard } = await upload("Yard");
    expect((await table.send("POST", "/archive")).status).toBe(200);
    const stored = await assets.kept(gm);
    expect((await upload("Mill")).status).toBe(409);
    expect(await assets.kept(gm)).toBe(stored);
    expect((await images()).images).toEqual([yard]);
  });

  it("pages through pictures", async () => {
    for (const name of ["Yard", "Mill", "Quay"]) await upload(name);
    const first = await table.get<MediaPage>("/images?limit=2");
    expect(first.images).toHaveLength(2);
    const second = await table.get<MediaPage>(`/images?limit=2&cursor=${first.nextCursor}`);
    expect(second.nextCursor).toBeNull();
    const names = [...first.images, ...second.images].map(({ name }) => name);
    expect(names.sort()).toEqual(["Mill", "Quay", "Yard"]);
  });
});
