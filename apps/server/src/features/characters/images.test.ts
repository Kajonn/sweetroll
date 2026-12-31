import { randomUUID } from "node:crypto";
import type { CharacterPlay, ImageState, PortraitState, Publication, Workspace } from "@sweetroll/contracts";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import {
  createTestCharacter,
  type Failure,
  type TestCharacter,
  testCharacter,
} from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { createTestAssets, picture, type TestAssets } from "../../testing/images.ts";

/** Rules with a sword that has art, made and published by `author`. */
async function publishSword(author: TestClient): Promise<string> {
  const { system } = (await author.call<Workspace>("POST", "/systems", { name: "Swords", ...key() })).body;
  const path = `/systems/${system.systemId}`;
  await author.call("PUT", `${path}/draft`, { document: derivedTemplateDocument(), expectedRevision: 1 });
  await author.call("PUT", `${path}/templates/sword/image`, {
    description: "A sword",
    contentType: "image/png",
    dataBase64: (await picture("silver")).toString("base64"),
    expectedRevision: 2,
    ...key(),
  });
  const version = { expectedRevision: 3, semanticVersion: "1.0.0", ...key() };
  const { status, body } = await author.call<Publication>("POST", `${path}/publish`, version);
  if (status !== 201) throw new Error(`publish failed: ${JSON.stringify(body)}`);
  await author.call("PUT", `${path}/sharing`, { access: "public" });
  return body.versionId;
}

describe.skipIf(!hasTestDatabase)("pictures of a character", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let assets: TestAssets;
  let versionId: string;
  let ada: TestClient;
  let bob: TestClient;
  let hero: TestCharacter;

  beforeAll(async () => {
    db = await createTestDatabase();
    assets = await createTestAssets(db.pool);
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets: assets.store }));
    versionId = await publishSword(await clientFor(app, "author"));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
    await assets?.remove();
  });
  beforeEach(async () => {
    assets.setVerdict(async () => "clean");
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
    hero = await createTestCharacter(ada, versionId);
  });

  const upload = async (more: object = {}, color = "red") => ({
    description: " Aria ",
    contentType: "image/png",
    dataBase64: (await picture(color)).toString("base64"),
    ...key(),
    ...more,
  });
  const setPortrait = async (expectedPortraitRevision: number, more: object = {}, color?: string) =>
    ada.call<PortraitState & Failure>(
      "PUT",
      `${hero.path}/portrait`,
      await upload({ expectedCharacterRevision: 1, expectedPortraitRevision, ...more }, color),
    );
  async function carrySword(): Promise<{ entryId: string; path: string }> {
    const entryId = randomUUID();
    await hero.send("POST", "/entries", { entryId, slotId: "inventory", templateId: "sword" });
    return { entryId, path: `${hero.path}/entries/${entryId}/image` };
  }

  it("keeps one portrait, apart from the revision of the sheet", async () => {
    expect(await hero.get("/portrait")).toEqual({ revision: 0, portrait: null });
    const { status, body } = await setPortrait(0);
    expect(status).toBe(200);
    expect(body).toMatchObject({ revision: 1, portrait: { description: "Aria", width: 40, height: 30 } });
    expect(await hero.get("/portrait")).toEqual(body);
    expect((await hero.sheet()).revision).toBe(1);
    expect((await hero.get<CharacterPlay>("/play")).portrait).toEqual(body);

    const file = `${hero.path}/portrait/${body.portrait?.fileId}`;
    expect((await ada.call("GET", file)).bytes).toHaveLength(body.portrait?.sizeBytes ?? 0);
    const thumbnails = [`${file}/thumbnail`, `${hero.path}/portrait/thumbnail`];
    for (const path of thumbnails) {
      expect((await ada.call("GET", path)).headers["content-type"]).toBe("image/webp");
      expect((await bob.call("GET", path)).status).toBe(404);
    }

    const next = (await setPortrait(1, {}, "blue")).body;
    expect(next.portrait?.fileId).not.toBe(body.portrait?.fileId);
    expect((await ada.call("GET", file)).status).toBe(404);
    expect(await assets.kept(ada)).toBe(1);
    const removed = await ada.call("DELETE", `${hero.path}/portrait`, {
      expectedCharacterRevision: 1,
      expectedPortraitRevision: 2,
      ...key(),
    });
    expect(removed).toMatchObject({ status: 200, body: { revision: 3, portrait: null } });
    expect(await assets.kept(ada)).toBe(0);
    expect((await ada.call("GET", `${hero.path}/portrait/thumbnail`)).status).toBe(404);
  });

  it("answers a retry while its picture is the one that is shown", async () => {
    const keyed = key();
    const first = await setPortrait(0, keyed);
    const again = await setPortrait(0, keyed);
    expect([again.body, again.headers["idempotent-replay"]]).toEqual([first.body, "true"]);
    expect((await setPortrait(0, { ...keyed, description: "Else" })).body.error.code).toBe(
      "idempotency_mismatch",
    );
    await setPortrait(1);
    expect((await setPortrait(0, keyed)).status).toBe(409);
    expect(await assets.kept(ada)).toBe(1);
  });

  it("refuses a picture for another state of the character, and keeps none of it", async () => {
    expect(await setPortrait(1)).toMatchObject({
      status: 409,
      body: { error: { details: { latestRevision: 0 } } },
    });
    expect((await setPortrait(0, { expectedCharacterRevision: 2 })).status).toBe(409);
    expect((await setPortrait(0, { contentType: "image/webp" })).status).toBe(422);
    assets.setVerdict(async () => "infected");
    expect((await setPortrait(0)).status).toBe(422);
    assets.setVerdict(async () => "clean");
    const body = await upload({ expectedCharacterRevision: 1, expectedPortraitRevision: 0 });
    expect((await bob.call("PUT", `${hero.path}/portrait`, body)).status).toBe(404);
    const both = await Promise.all([setPortrait(0), setPortrait(0, {}, "blue")]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await assets.kept(ada)).toBe(1);
    await hero.send("PATCH", "", { command: "archive" });
    expect((await setPortrait(1, { expectedCharacterRevision: 2 })).status).toBe(409);
  });

  it("shows an entry's template art until the entry has its own", async () => {
    const { entryId, path } = await carrySword();
    const inherited = (await ada.call<ImageState>("GET", path)).body;
    expect(inherited).toMatchObject({ revision: 0, image: { description: "A sword" } });
    expect((await ada.call("GET", `${path}/${inherited.image?.fileId}`)).status).toBe(200);
    expect((await ada.call("GET", `${hero.path}/entries/${randomUUID()}/image`)).status).toBe(404);

    const command = { expectedCharacterRevision: 2, expectedImageRevision: 0 };
    const own = await ada.call<ImageState>("PUT", path, await upload(command));
    expect(own).toMatchObject({ status: 200, body: { revision: 1, image: { description: "Aria" } } });
    expect((await ada.call("GET", `${path}/${inherited.image?.fileId}`)).status).toBe(404);
    expect((await ada.call("GET", `${path}/${own.body.image?.fileId}/thumbnail`)).status).toBe(200);
    const none = await ada.call("DELETE", path, { ...command, expectedImageRevision: 1, ...key() });
    expect(none.body).toEqual({ revision: 2, image: null });
    expect((await hero.get<CharacterPlay>("/play")).entryImages).toEqual([
      { entryId, revision: 2, image: null },
    ]);
    expect(await assets.kept(ada)).toBe(0);
  });

  it("gives a copy its own pictures, and drops them with the entry", async () => {
    const { entryId, path } = await carrySword();
    const command = { expectedCharacterRevision: 2, expectedImageRevision: 0 };
    const own = (await ada.call<ImageState>("PUT", path, await upload(command))).body;
    const portrait = (await setPortrait(0, { expectedCharacterRevision: 2 })).body;
    const { body } = await ada.call<{ characterId: string }>("POST", `${hero.path}/duplicate`, key());
    const copy = testCharacter(ada, body.characterId);
    expect(await copy.get("/portrait")).toEqual({ ...portrait, revision: 1 });
    expect(await copy.get(`/entries/${entryId}/image`)).toEqual({ ...own, revision: 1 });

    expect((await hero.send("DELETE", `/entries/${entryId}`)).status).toBe(200);
    expect((await ada.call("GET", path)).status).toBe(404);
    // The copy still shows it.
    expect(await assets.kept(ada)).toBe(2);
    expect((await copy.send("DELETE", `/entries/${entryId}`)).status).toBe(200);
    expect(await assets.kept(ada)).toBe(1);
  });
});
