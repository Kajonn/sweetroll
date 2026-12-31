import type {
  Campaign,
  CampaignCompositionCheck,
  CampaignCompositionResult,
  CampaignTemplate,
  CharacterSheet,
  Composition,
  CompositionOptions,
} from "@sweetroll/contracts";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { createTestCharacter, publishRules, type TestCharacter } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import {
  compiledExtension,
  compiledPackage,
  forTheStrong,
  insertSystem,
  insertVersion,
  withLuck,
} from "../../testing/systems.ts";

describe.skipIf(!hasTestDatabase)("moving a campaign to other rules", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let gm: TestClient;
  let mara: TestClient;
  let systemId: string;
  let versionId: string;
  let table: TestTable;
  let hero: TestCharacter;
  let blade: CampaignTemplate;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    [gm, mara] = (await Promise.all(["gm", "mara"].map((name) => clientFor(app, name)))) as [
      TestClient,
      TestClient,
    ];
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    ({ systemId, versionId } = await publishRules(db.pool, gm, derivedTemplateDocument()));
    table = await openTestTable(gm, versionId);
    await table.join(mara);
    hero = await createTestCharacter(mara, versionId);
    const adopted = await table.send(
      "POST",
      `/characters/${hero.characterId}/adopt`,
      { expectedCharacterRevision: 1, acknowledgedDisclosure: true },
      mara,
    );
    expect(adopted.status).toBe(200);
    const template = await gm.call<CampaignTemplate>("POST", `${table.path}/item-templates`, {
      kind: "item",
      baseTemplateId: "sword",
      content: { name: "Reed blade" },
      ...key(),
    });
    expect(template.status).toBe(201);
    blade = template.body;
  });

  const publish = (document: SystemDocumentV1, version: string) =>
    insertVersion(db.pool, systemId, compiledPackage(systemId, document, version));
  const rules = (systemVersionId: string, ...extensions: Composition["extensions"]): Composition => ({
    systemVersionId,
    extensions,
  });
  const check = (target: Composition) =>
    gm.call<CampaignCompositionCheck>("POST", `${table.path}/composition-check`, { target });
  const move = (target: Composition, body: object = {}) =>
    table.send<CampaignCompositionResult>("POST", "/composition", { target, ...body });
  /** The rules of the campaign, its character and what a new character starts on. */
  const allRules = async () => [
    (await table.get<Campaign>()).systemVersionId,
    (await hero.sheet()).systemVersionId,
  ];

  it("takes everything in it along, and back", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const options = await table.get<CompositionOptions>("/composition-options");
    expect(options.systemUpgrades.map((choice) => choice.versionId)).toEqual([later]);
    const { body: outlook } = await check(rules(later));
    expect(outlook).toMatchObject({
      ok: true,
      direction: "upgrade",
      characters: [{ characterId: hero.characterId, ok: true }],
      templates: [{ templateId: blade.templateId, ok: true }],
    });
    expect(await allRules()).toEqual([versionId, versionId]);

    const moved = await move(rules(later));
    expect(moved).toMatchObject({ status: 200, body: { systemVersionId: later } });
    expect(await allRules()).toEqual([later, later]);
    expect((await hero.sheet()).values.luck).toBe(3);
    const template = await table.get<CampaignTemplate>(`/item-templates/${blade.templateId}`);
    expect(template.content).toMatchObject({ name: "Reed blade", base: { versionId: later } });
    expect(template.revision).toBe(blade.revision + 1);

    expect((await move(rules(versionId))).status).toBe(200);
    expect(await allRules()).toEqual([versionId, versionId]);
    expect((await hero.sheet()).values).not.toHaveProperty("luck");
  });

  it("stays when one character cannot follow, and says who", async () => {
    const strong = await publish(forTheStrong(), "2.0.0");
    const { body: outlook } = await check(rules(strong));
    expect(outlook).toMatchObject({ ok: false, characters: [{ name: "Aria", ok: false }] });
    const refused = await move(rules(strong));
    expect(refused.status).toBe(409);
    expect(refused.body.error.message).toContain("Aria");
    expect(await allRules()).toEqual([versionId, versionId]);
    expect((await table.get<CampaignTemplate>(`/item-templates/${blade.templateId}`)).revision).toBe(1);
  });

  it("adds an extension without touching templates", async () => {
    const extensionId = await insertSystem(db.pool, {
      ownerId: gm.userId,
      access: "public",
      baseSystemId: systemId,
    });
    const base = compiledPackage(systemId, derivedTemplateDocument());
    const extension = compiledExtension(extensionId, base);
    await insertVersion(db.pool, extensionId, extension, { baseVersionId: versionId });
    const target = rules(versionId, { extensionId, versionId: extension.versionId });
    expect((await check(target)).body).toMatchObject({ ok: true, templates: [] });
    expect((await move(target)).status).toBe(200);
    expect((await hero.sheet()).extensions).toHaveLength(1);
    expect((await table.get<CampaignTemplate>(`/item-templates/${blade.templateId}`)).revision).toBe(1);
  });

  it("moves once when it is asked twice", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const { revision } = await table.get<Campaign>();
    const [one, two] = [key(), key()];
    const asked = (more: object) => move(rules(later), { expectedCampaignRevision: revision, ...more });
    const replies = await Promise.all([asked(one), asked(two), asked(one)]);
    const successes = replies.filter(({ status }) => status === 200);
    expect(replies.every(({ status }) => status === 200 || status === 409)).toBe(true);
    expect(new Set(successes.map(({ body }) => body.revision))).toEqual(new Set([revision + 1]));
    const again = await Promise.all([asked(one), asked(two)]);
    expect(again.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await allRules()).toEqual([later, later]);
  });

  it("loses no change that a player makes meanwhile", async () => {
    const later = await publish(withLuck(), "1.1.0");
    const { revision } = await hero.sheet();
    const [moved, edited] = await Promise.all([
      move(rules(later)),
      hero.send("POST", "/fields/ability/set", { value: 14, expectedRevision: revision }),
    ]);
    expect(moved.status).toBe(200);
    expect([200, 409]).toContain(edited.status);
    const sheet: CharacterSheet = await hero.sheet();
    expect(sheet.systemVersionId).toBe(later);
    expect(sheet.values.ability).toBe(edited.status === 200 ? 14 : 10);
    // One revision for each change that was made.
    expect(sheet.revision).toBe(revision + (edited.status === 200 ? 2 : 1));
  });
});
