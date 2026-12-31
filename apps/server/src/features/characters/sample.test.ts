import { randomUUID } from "node:crypto";
import type { ExtensionWorkspace, PlayedSample, Publication, Workspace } from "@sweetroll/contracts";
import { derivedTemplateDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { packDocument } from "../../testing/systems.ts";

const allElements = ({ view }: PlayedSample) =>
  view.sheets.flatMap((sheet) => sheet.sections.flatMap((section) => section.elements));

describe.skipIf(!hasTestDatabase)("playing a sample character on a draft", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let ada: TestClient;
  let bob: TestClient;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  async function draft(document: SystemDocumentV1) {
    const { body } = await ada.call<Workspace>("POST", "/systems", { name: "Wayfarer", ...key() });
    const { systemId } = body.system;
    const save = async (next: SystemDocumentV1, expectedRevision: number) => {
      const saved = await ada.call("PUT", `/systems/${systemId}/draft`, { document: next, expectedRevision });
      expect(saved.status).toBe(200);
    };
    await save(document, 1);
    const ask = <T = PlayedSample>(request: object, client = ada) =>
      client.call<T>("POST", `/systems/${systemId}/sample`, request);
    const play = async (request: object) => {
      const { status, body } = await ask(request);
      expect(status, JSON.stringify(body)).toBe(200);
      return body;
    };
    return { systemId, save, ask, play };
  }

  it("keeps the sample from one change to the next, and stores nothing", async () => {
    const { play } = await draft(derivedTemplateDocument());
    const start = await play({});
    expect(start).toMatchObject({ revision: 2, entityId: "character", fresh: true, roll: null, push: null });

    const stronger = await play({
      sample: start.sample,
      change: { kind: "setField", fieldId: "ability", value: 16 },
    });
    expect(stronger.fresh).toBe(false);
    const values = allElements(stronger).filter((element) => element.kind === "field");
    expect(values.find(({ fieldId }) => fieldId === "ability")?.value).toBe(16);

    const hurt = await play({
      sample: stronger.sample,
      change: { kind: "adjustResource", resourceId: "health", delta: -3 },
    });
    expect(hurt.sample.state.values.ability).toBe(16);
    expect(hurt.sample.state.values.health).toMatchObject({ current: 7 });
    const { rows } = await db.pool.query("SELECT 1 FROM characters UNION ALL SELECT 1 FROM rolls");
    expect(rows).toEqual([]);
  });

  it("rolls with an item, and pushes the roll", async () => {
    const { play } = await draft(derivedTemplateDocument());
    const entryId = randomUUID();
    const { sample } = await play({
      change: { kind: "addEntry", entryId, slotId: "inventory", templateId: "sword" },
    });
    expect(Object.keys(sample.state.entries)).toEqual([entryId]);

    const rolled = await play({ sample, change: { kind: "act", actionId: "sword_pool", entryId } });
    expect(rolled.roll).toMatchObject({ actionId: "sword_pool", audience: "owner_only" });
    expect(rolled.push?.options).toMatchObject({ canPush: true, maxAttempts: 2 });
    const { rollId, ...parent } = rolled.roll ?? { rollId: "" };
    const pushed = await play({
      sample: rolled.sample,
      change: { kind: "push", parent, context: rolled.push?.context },
    });
    expect(pushed.roll).toMatchObject({ actionId: "sword_pool" });
    expect(pushed.roll?.rollId).not.toBe(rollId);
  });

  it("draws from a deck until it is empty", async () => {
    const { play } = await draft(emberRoadDocument);
    let played = await play({});
    expect(played.decks).toEqual([{ deckId: "omen_deck", label: "Omen deck", total: 12, remaining: 12 }]);
    for (const remaining of [10, 8]) {
      const change = { kind: "act", actionId: "read_omens" };
      played = await play({ sample: played.sample, change });
      expect(played.decks[0]?.remaining).toBe(remaining);
    }
    const shuffled = { kind: "act", actionId: "gather_omens" };
    played = await play({ sample: played.sample, change: shuffled });
    expect(played.decks[0]?.remaining).toBe(12);
  });

  it("rolls against itself and answers a fixed total", async () => {
    const document = structuredClone(emberRoadDocument);
    const formula = { context: "roll", resultType: "number", fallback: 0 } as const;
    document.expressions.push(
      { ...formula, id: "attack_expr", source: "target.defense * 100" },
      { ...formula, id: "answer_expr", source: "opposed.total * 100" },
    );
    const roll = { kind: "roll" as const, inputs: [], outputTemplate: "{total}" };
    document.actions.push(
      {
        ...roll,
        id: "attack",
        label: "Attack",
        expressionId: "attack_expr",
        target: { entityId: "character" },
      },
      { ...roll, id: "answer", label: "Answer", expressionId: "answer_expr", respondsTo: true },
    );
    document.sheets[0]?.sections[0]?.elements.push(
      { kind: "action", id: "attack_element", actionId: "attack" },
      { kind: "action", id: "answer_element", actionId: "answer" },
    );
    const { play } = await draft(document);
    const { view } = await play({});
    const attack = { kind: "act", actionId: "attack", targetCharacterId: randomUUID() };
    expect((await play({ change: attack })).roll?.total).toBe(Number(view.derivedValues.defense) * 100);
    const answer = { kind: "act", actionId: "answer", respondsTo: randomUUID() };
    expect((await play({ change: answer })).roll?.total).toBe(1000);
  });

  it("starts anew when the draft no longer has what the sample is made of", async () => {
    const { play, save } = await draft(derivedTemplateDocument());
    const { sample } = await play({ change: { kind: "setField", fieldId: "ability", value: 16 } });
    const document = derivedTemplateDocument();
    const ability = document.entities[0]?.fields.find(({ id }) => id === "ability");
    Object.assign(ability ?? {}, { max: 12 });
    await save(document, 2);
    const again = await play({ sample });
    expect(again).toMatchObject({ revision: 3, fresh: true });
    expect(again.sample.state.values.ability).toBe(10);
  });

  it("says what is wrong, and tells others nothing", async () => {
    const { ask, save } = await draft(derivedTemplateDocument());
    expect((await ask({}, bob)).status).toBe(404);
    expect((await ask({ entityId: "dragon" })).status).toBe(422);
    expect((await ask({ change: { kind: "setField", fieldId: "ability", value: 99 } })).status).toBe(422);

    const broken = derivedTemplateDocument();
    if (broken.expressions[0]) broken.expressions[0].source = "fields.nothing";
    await save(broken, 2);
    const refused = await ask<{ error: { details: { diagnostics: { path: string }[] } } }>({});
    expect(refused.status).toBe(422);
    expect(refused.body.error.details.diagnostics[0]?.path).toBe("/expressions/0/source");
  });

  it("plays an extension on its base version", async () => {
    const { systemId } = await draft(derivedTemplateDocument());
    const published = { expectedRevision: 2, semanticVersion: "1.0.0", ...key() };
    const { body: version } = await ada.call<Publication>("POST", `/systems/${systemId}/publish`, published);
    const { body: made } = await ada.call<ExtensionWorkspace>("POST", `/systems/${systemId}/extensions`, {
      baseVersionId: version.versionId,
      name: "Test pack",
      ...key(),
    });
    const { extensionId } = made.extension;
    const saved = await ada.call("PUT", `/extensions/${extensionId}/draft`, {
      document: packDocument,
      expectedRevision: 1,
    });
    expect(saved.status).toBe(200);
    const entry = {
      entryId: randomUUID(),
      slotId: derivedTemplateDocument().slots.find(({ accepts }) => accepts.includes("item"))?.id,
      templateId: "frost_pack_cloak",
      extensionId,
      source: { kind: "system", templateId: "frost_pack_cloak", extensionId },
    };
    const { status, body } = await ada.call<PlayedSample>("POST", `/extensions/${extensionId}/sample`, {
      change: { kind: "addEntry", ...entry },
    });
    expect(status, JSON.stringify(body)).toBe(200);
    const names = allElements(body).flatMap((element) =>
      element.kind === "slot" ? element.entries.map(({ label }) => label) : [],
    );
    expect(names).toEqual(["Frost cloak"]);
    expect((await bob.call("POST", `/extensions/${extensionId}/sample`, {})).status).toBe(404);
  });
});
