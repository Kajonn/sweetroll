import { randomUUID } from "node:crypto";
import type { FogStroke, Media, Scene, SceneState } from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { type Failure, publishRules } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { createTestAssets, picture, type TestAssets } from "../../testing/images.ts";
import { covers } from "./fog.ts";

describe.skipIf(!hasTestDatabase)("scenes", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let assets: TestAssets;
  let gm: TestClient;
  let table: TestTable;
  let yard: string;
  let crypt: string;

  async function made<T>(answer: Promise<{ status: number; body: T }>): Promise<T> {
    const { status, body } = await answer;
    if (status >= 300) throw new Error(`answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    assets = await createTestAssets(db.pool);
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets: assets.store }));
    gm = await clientFor(app, "gm");
    table = await openTestTable(gm, (await publishRules(db.pool, gm)).versionId);
    const upload = async (name: string, color: string) =>
      made(
        gm.call<Media>("POST", `${table.path}/images`, {
          name,
          contentType: "image/png",
          dataBase64: (await picture(color)).toString("base64"),
          ...key(),
        }),
      );
    yard = (await upload("Yard", "#335577")).fileId;
    crypt = (await upload("Crypt", "#113355")).fileId;
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
    await assets?.remove();
  });

  /** A new scene, and ways to change it at the revision it has. */
  async function newScene() {
    let scene = await made(
      gm.call<SceneState>("POST", `${table.path}/scenes`, { backgroundFileId: yard, ...key() }),
    );
    const { sceneId } = scene;
    const path = `/scenes/${sceneId}`;
    const attempt = (method: string, below: string, body: object) =>
      gm.call<SceneState & Failure>(method, path + below, {
        expectedSceneRevision: scene.revision,
        ...key(),
        ...body,
      });
    const change = async (method: string, below: string, body: object = {}) => {
      scene = await made(attempt(method, below, body));
      return scene;
    };
    return {
      sceneId,
      attempt,
      change,
      draw: (mode: FogStroke["mode"], ...runs: FogStroke["runs"]) =>
        change("POST", "/fog-edits", { op: { mode, runs } }),
      place: async (label: string, x: number, y: number) =>
        (
          await change("POST", "/tokens", { label, x, y, size: 0.1, visible: true, imageFileId: null })
        ).tokens.at(-1)?.tokenId as string,
      whole: () => made(gm.call<Scene>("GET", path)),
      /** The labels of the tokens that stand in the open. */
      async inTheOpen(): Promise<string[]> {
        const { rows } = await db.pool.query<{ label: string }>(
          "SELECT label FROM scene_tokens WHERE scene_id = $1 AND revealed ORDER BY placed",
          [sceneId],
        );
        return rows.map(({ label }) => label);
      },
      async imageRevision(): Promise<number> {
        const { rows } = await db.pool.query("SELECT image_revision FROM scenes WHERE id = $1", [sceneId]);
        return rows[0]?.image_revision;
      },
    };
  }

  it("knows which tokens stand in the open, whatever moved: the token or the fog", async () => {
    const scene = await newScene();
    const left = await scene.place("left", 0.25, 0.5);
    await scene.place("right", 0.75, 0.5);
    expect(await scene.inTheOpen()).toEqual([]);

    await scene.draw("reveal", { x: 0, y: 0.5, r: 0.5 });
    expect(await scene.inTheOpen()).toEqual(["left"]);
    await scene.place("new", 0.1, 0.5);
    expect(await scene.inTheOpen()).toEqual(["left", "new"]);
    await scene.change("PATCH", `/tokens/${left}`, { x: 0.9, y: 0.5 });
    expect(await scene.inTheOpen()).toEqual(["new"]);
    await scene.change("PATCH", `/tokens/${left}`, { x: 0.3, y: 0.5 });
    await scene.draw("conceal", { x: 0.3, y: 0.5, r: 0.05 }, { x: 0.8, y: 0.8, r: 0.01 });
    expect(await scene.inTheOpen()).toEqual(["new"]);
  });

  it("agrees with its strokes at any place, however small or large they are", async () => {
    const scene = await newScene();
    const places = [0, 1e-300, 0.1, 0.5, 0.95, 1];
    const strokes: FogStroke[] = [
      { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 0.5 }] },
      {
        mode: "conceal",
        runs: [
          { x: 0.1, y: 0.1, r: 1e-300 },
          { x: 0.5, y: 0.5, r: 0.1 },
        ],
      },
      {
        mode: "reveal",
        runs: [
          { x: 0, y: 0, r: 1e-200 },
          { x: 0.95, y: 1, r: 0.05 },
        ],
      },
    ];
    for (const { mode, runs } of strokes) await scene.draw(mode, ...runs);
    const expected: string[] = [];
    for (const x of places) {
      for (const y of places) {
        const label = `${x} ${y}`;
        await scene.place(label, x, y);
        const last = strokes.findLast(({ runs }) => runs.some((dab) => covers(dab, { x, y })));
        if (last?.mode === "reveal") expected.push(label);
      }
    }
    expect(expected.length).toBeGreaterThan(3);
    expect(await scene.inTheOpen()).toEqual(expected);
    expect((await scene.whole()).fog).toEqual(strokes);
  });

  it("drops what a stroke over the whole map covers", async () => {
    const scene = await newScene();
    await scene.draw("reveal", { x: 0.1, y: 0.1, r: 0.1 });
    await scene.draw(
      "conceal",
      { x: 0.2, y: 0.2, r: 0.1 },
      { x: 0.5, y: 0.5, r: 1 },
      { x: 0.3, y: 0.3, r: 0.1 },
    );
    await scene.draw("reveal", { x: 0.4, y: 0.4, r: 0.1 });

    expect((await scene.whole()).fog).toEqual([
      { mode: "conceal", runs: [{ x: 0.5, y: 0.5, r: 1 }] },
      { mode: "reveal", runs: [{ x: 0.4, y: 0.4, r: 0.1 }] },
    ]);
  });

  it("changes what a display downloads only when the map or its fog changes", async () => {
    const scene = await newScene();
    const token = await scene.place("Silt", 0.5, 0.5);
    await scene.change("PATCH", `/tokens/${token}`, { x: 0.1, y: 0.1 });
    await scene.change("PATCH", "", { backgroundFileId: yard });
    expect(await scene.imageRevision()).toBe(1);
    await scene.draw("reveal", { x: 0.1, y: 0.1, r: 0.1 });
    expect(await scene.imageRevision()).toBe(2);
    await scene.change("DELETE", `/tokens/${token}`);
    await scene.change("PATCH", "", { backgroundFileId: crypt });
    expect(await scene.imageRevision()).toBe(3);
    expect(await scene.whole()).toMatchObject({ revision: 7, fog: [], tokens: [] });
  });

  it("has room for 200 tokens", async () => {
    const scene = await newScene();
    await db.pool.query(
      `INSERT INTO scene_tokens (id, scene_id, placed, label, x, y, size, visible, revealed)
       SELECT gen_random_uuid(), $1, -n, 'Rat', 0.5, 0.5, 0.1, true, false FROM generate_series(1, 199) n`,
      [scene.sceneId],
    );
    await scene.place("Silt", 0.5, 0.5);
    const token = { label: "Mara", x: 0.5, y: 0.5, size: 0.1, visible: true, imageFileId: null };
    const { status, body } = await scene.attempt("POST", "/tokens", token);
    expect([status, body.error.code]).toEqual([413, "too_large"]);
    expect((await scene.whole()).tokens).toHaveLength(200);
  });

  it("has room for 50,000 dabs, and for more after a stroke over the whole map", async () => {
    const scene = await newScene();
    await db.pool.query("UPDATE scenes SET dabs = 49999 WHERE id = $1", [scene.sceneId]);
    await scene.draw("reveal", { x: 0.1, y: 0.1, r: 0.1 });
    const op = { mode: "reveal", runs: [{ x: 0.1, y: 0.1, r: 0.1 }] };
    const { status, body } = await scene.attempt("POST", "/fog-edits", { op });
    expect([status, body.error.code]).toEqual([413, "too_large"]);
    expect(body.error.message).toMatch(/whole scene/);

    await scene.draw("conceal", { x: 0.5, y: 0.5, r: 1 });
    await scene.draw("reveal", { x: 0.1, y: 0.1, r: 0.1 });
    expect((await scene.whole()).fog).toHaveLength(2);
  });

  it("takes one of two changes at the same revision", async () => {
    const scene = await newScene();
    const token = await scene.place("Silt", 0.5, 0.5);
    const move = (x: number) => scene.attempt("PATCH", `/tokens/${token}`, { x, y: 0.5 });
    const answers = await Promise.all([move(0.1), move(0.2), move(0.3)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    const refused = answers.find(({ status }) => status === 409);
    expect(refused?.body.error.details?.latestRevision).toBe(3);
  });

  it("keeps an image that a scene takes at the same moment as it is deleted", async () => {
    for (let round = 0; round < 5; round += 1) {
      const { fileId } = await made(
        gm.call<Media>("POST", `${table.path}/images`, {
          name: `Hall ${round}`,
          contentType: "image/png",
          dataBase64: (await picture(`#${round}${round}5577`)).toString("base64"),
          ...key(),
        }),
      );
      const [created, deleted] = await Promise.all([
        gm.call("POST", `${table.path}/scenes`, { backgroundFileId: fileId, ...key() }),
        gm.call("DELETE", `${table.path}/images/${fileId}`, { expectedRevision: 1, ...key() }),
      ]);
      expect([
        [201, 409],
        [404, 200],
      ]).toContainEqual([created.status, deleted.status]);
    }
  });

  it("answers a retry as before, also when the token or the image is gone by then", async () => {
    const scene = await newScene();
    const token = await scene.place("Silt", 0.5, 0.5);
    const removal = { ...key(), expectedSceneRevision: 2 };
    const first = await gm.call("DELETE", `/scenes/${scene.sceneId}/tokens/${token}`, removal);
    const again = await gm.call("DELETE", `/scenes/${scene.sceneId}/tokens/${token}`, removal);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.body).toEqual(first.body);
  });

  it("does not answer a retry to who is no longer a GM", async () => {
    const co = await clientFor(app, "co");
    await table.join(co, "co_gm");
    const { sceneId } = await newScene();
    const stroke = {
      op: { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 0.1 }] },
      expectedSceneRevision: 1,
      ...key(),
    };
    expect((await co.call("POST", `/scenes/${sceneId}/fog-edits`, stroke)).status).toBe(200);
    await made(table.send("PATCH", `/members/${co.userId}`, { role: "player" }));
    expect((await co.call("POST", `/scenes/${sceneId}/fog-edits`, stroke)).status).toBe(404);
  });

  it("lists the newest first", async () => {
    const made = [await newScene(), await newScene(), await newScene()].map(({ sceneId }) => sceneId);
    type Page = { scenes: { sceneId: string }[]; nextCursor: string | null };
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await table.get(`/scenes?limit=2${cursor === null ? "" : `&cursor=${cursor}`}`);
      seen.push(...page.scenes.map(({ sceneId }) => sceneId));
      cursor = page.nextCursor;
    } while (cursor !== null);

    expect(seen.slice(0, 3)).toEqual(made.reverse());
    expect(new Set(seen).size).toBe(seen.length);
    expect(await table.get(`/scenes?cursor=${randomUUID()}`)).toEqual({ scenes: [], nextCursor: null });
  });
});
