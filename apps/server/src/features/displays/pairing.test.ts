import type { DisplayList, Media, SceneState } from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashSecret } from "../../identity/secrets.ts";
import { runMaintenance } from "../../kernel/maintenance.ts";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { type Failure, publishRules } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { pair, redeem } from "../../testing/displays.ts";
import { createTestAssets, picture, type TestAssets } from "../../testing/images.ts";

describe.skipIf(!hasTestDatabase)("pairing a display", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let assets: TestAssets;
  let gm: TestClient;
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

  const askCode = (table: TestTable) =>
    gm.call<{ code: string } & Failure>("POST", `${table.path}/display-codes`);
  async function codeOf(table: TestTable): Promise<string> {
    const { status, body } = await askCode(table);
    if (status !== 201) throw new Error(JSON.stringify(body));
    return body.code;
  }
  const displaysOf = async (table: TestTable) =>
    (await table.get<DisplayList>("/display-credentials")).displays;
  const revoke = (table: TestTable, displayId: string) =>
    gm.call("POST", `${table.path}/displays/${displayId}/revoke`);

  it("takes a code once, also from two screens at the same moment", async () => {
    const table = await openTestTable(gm, versionId);
    const code = await codeOf(table);
    const answers = await Promise.all([redeem(app, code), redeem(app, code), redeem(app, code)]);
    expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([200, 404, 404]);
    expect(await displaysOf(table)).toHaveLength(1);
  });

  it("keeps neither the code nor the secret in the database", async () => {
    const table = await openTestTable(gm, versionId);
    const code = await codeOf(table);
    const { headers } = await pair(app, await codeOf(table));
    const { rows } = await db.pool.query<{ row: string }>(
      `SELECT c::text AS row FROM display_codes c UNION ALL SELECT d::text FROM displays d
       UNION ALL SELECT r::text FROM command_receipts r UNION ALL SELECT a::text FROM audit_log a`,
    );
    const all = rows.map(({ row }) => row).join("\n");
    expect(all).toContain(hashSecret(code));
    expect(all).not.toContain(code);
    expect(all).not.toContain(headers["x-display-secret"]);
  });

  it("refuses a code that is too old or from an archived campaign", async () => {
    const table = await openTestTable(gm, versionId);
    const old = await codeOf(table);
    await db.pool.query("UPDATE display_codes SET expires_at = now() WHERE code_hash = $1", [
      hashSecret(old),
    ]);
    expect((await redeem(app, old)).statusCode).toBe(404);

    const code = await codeOf(table);
    await table.send("POST", "/archive");
    expect((await redeem(app, code)).statusCode).toBe(404);
    expect((await askCode(table)).status).toBe(409);
    // The code still holds when the campaign is back in time.
    await table.send("POST", "/recover");
    expect((await redeem(app, code)).statusCode).toBe(200);
  });

  it("makes five codes at most that still hold, whoever is first", async () => {
    const table = await openTestTable(gm, versionId);
    const answers = await Promise.all(Array.from({ length: 7 }, () => askCode(table)));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 201, 201, 201, 201, 409, 409]);
    await db.pool.query("UPDATE display_codes SET expires_at = now() WHERE campaign_id = $1", [
      table.campaignId,
    ]);
    expect((await askCode(table)).status).toBe(201);
  });

  it("has room for 50 displays, not counting revoked ones", async () => {
    const table = await openTestTable(gm, versionId);
    const { displayId } = await pair(app, await codeOf(table));
    await db.pool.query(
      `INSERT INTO displays (id, campaign_id, secret_hash, created_at)
       SELECT gen_random_uuid(), $1, $2, now() FROM generate_series(1, 49)`,
      [table.campaignId, hashSecret("x")],
    );
    const refused = await askCode(table);
    expect([refused.status, refused.body.error.message]).toEqual([409, expect.stringMatching(/Revoke one/)]);
    expect((await revoke(table, displayId)).status).toBe(200);
    expect((await askCode(table)).status).toBe(201);
  });

  it("revokes a display once, also in an archived campaign", async () => {
    const table = await openTestTable(gm, versionId);
    const other = await openTestTable(gm, versionId);
    const { fileId } = (
      await gm.call<Media>("POST", `${table.path}/images`, {
        name: "Yard",
        contentType: "image/png",
        dataBase64: (await picture("#335577")).toString("base64"),
        ...key(),
      })
    ).body;
    const { sceneId } = (
      await gm.call<SceneState>("POST", `${table.path}/scenes`, { backgroundFileId: fileId, ...key() })
    ).body;
    const display = await pair(app, await codeOf(table));
    const map = `/displays/${display.displayId}/scenes/${sceneId}/image?rev=1`;
    await table.send("POST", "/archive");
    expect((await display.get(map)).status).toBe(200);

    expect((await revoke(other, display.displayId)).status).toBe(404);
    expect((await display.get(map)).status).toBe(200);
    expect((await revoke(table, display.displayId)).status).toBe(200);
    expect((await display.get(map)).status).toBe(404);
    expect((await revoke(table, display.displayId)).status).toBe(404);
    expect((await displaysOf(table))[0]?.revokedAt).toEqual(expect.any(String));
  });

  it("forgets old codes and revoked displays after a week", async () => {
    const table = await openTestTable(gm, versionId);
    const stays = await pair(app, await codeOf(table));
    const { displayId } = await pair(app, await codeOf(table));
    await revoke(table, displayId);
    await codeOf(table);
    // From the database, because the run also ends the sign-in of the GM.
    const left = async (from: "display_codes" | "displays") =>
      (await db.pool.query(`SELECT 1 FROM ${from} WHERE campaign_id = $1`, [table.campaignId])).rowCount;
    const run = (days: number) =>
      runMaintenance(
        { pool: db.pool, assets: { sweep: async () => 0 }, reportError: () => {} },
        new Date(Date.now() + days * 86_400_000),
      );

    await run(6);
    expect([await left("display_codes"), await left("displays")]).toEqual([1, 2]);
    await run(8);
    expect([await left("display_codes"), await left("displays")]).toEqual([0, 1]);
    const { rows } = await db.pool.query("SELECT 1 FROM displays WHERE id = $1", [stays.displayId]);
    expect(rows).toHaveLength(1);
  });
});
