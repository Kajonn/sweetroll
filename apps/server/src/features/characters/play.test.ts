import { randomUUID } from "node:crypto";
import type {
  ApplicableRolls,
  CharacterActivity,
  CharacterCommandResult,
  CharacterDecks,
  CharacterPage,
  PlayedActivity,
  PushOptions,
  Roll,
} from "@sweetroll/contracts";
import { derivedTemplateDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import {
  createTestCharacter,
  publishRules,
  type TestCharacter,
  testCharacter,
} from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";

/** The d20 rules with swords to carry and a deck to draw from. */
function rules() {
  const document = derivedTemplateDocument();
  document.referenceData = structuredClone(emberRoadDocument.referenceData);
  document.decks = structuredClone(emberRoadDocument.decks ?? []);
  const cardActions = emberRoadDocument.actions.filter(({ kind }) => kind === "draw" || kind === "shuffle");
  document.actions.push(...structuredClone(cardActions));
  document.sheets[0]?.sections[0]?.elements.push(
    ...cardActions.map(({ id }) => ({ kind: "action" as const, id: `${id}_element`, actionId: id })),
  );
  return document;
}

describe.skipIf(!hasTestDatabase)("playing a character", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let versionId: string;
  let ada: TestClient;
  let bob: TestClient;
  let hero: TestCharacter;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    ({ versionId } = await publishRules(db.pool, await clientFor(app, "author"), rules()));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    [ada, bob] = await Promise.all([clientFor(app, "ada"), clientFor(app, "bob")]);
    hero = await createTestCharacter(ada, versionId, { initialValues: { ability: 6, modifier: 2 } });
  });

  const act = (action: string, body: object = {}) =>
    hero.send<CharacterCommandResult>("POST", `/actions/${action}`, body);
  const events = async () => (await hero.get<CharacterActivity>("/activity?limit=100")).events;
  async function carry(more: object = {}): Promise<string> {
    const entryId = randomUUID();
    const added = await hero.send("POST", "/entries", {
      entryId,
      slotId: "inventory",
      templateId: "sword",
      ...more,
    });
    expect(added.status).toBe(200);
    return entryId;
  }
  const rollsOf = async () =>
    (await db.pool.query("SELECT id, parent_id FROM rolls WHERE character_id = $1", [hero.characterId])).rows;

  describe("fields and resources", () => {
    it("changes a field once per key, and says at which revision", async () => {
      const command = { value: 15, expectedRevision: 1, ...key() };
      const first = await hero.send("POST", "/fields/ability/set", command);
      expect(first).toMatchObject({ status: 200, body: { characterId: hero.characterId, revision: 2 } });
      expect((await hero.send("POST", "/fields/ability/set", command)).body).toEqual(first.body);
      const stale = await hero.send("POST", "/fields/ability/set", { value: 16, expectedRevision: 1 });
      expect(stale).toMatchObject({ status: 409, body: { error: { details: { latestRevision: 2 } } } });
      const reused = await hero.send("POST", "/fields/ability/set", { ...command, value: 16 });
      expect(reused.body.error.code).toBe("idempotency_mismatch");
      expect(await events()).toMatchObject([
        {
          kind: "character_field_set",
          characterRevision: 2,
          rollId: null,
          payload: { fieldId: "ability", changedDefinitionIds: ["ability"] },
        },
        { kind: "character_created" },
      ]);
    });

    it("keeps the revision when nothing changed", async () => {
      expect((await hero.send("POST", "/fields/ability/set", { value: 6 })).body.revision).toBe(1);
      expect((await hero.send("PUT", "/resources/health", { max: 10 })).body.revision).toBe(1);
      expect((await hero.sheet()).revision).toBe(1);
      expect(await events()).toHaveLength(3);
    });

    it("bumps, adjusts and sets a resource within its limits", async () => {
      expect((await hero.send("POST", "/resources/health/bump", { direction: "down" })).status).toBe(200);
      expect((await hero.sheet()).values.health).toEqual({ current: 9, max: 10 });
      await hero.send("POST", "/resources/health/adjust", { delta: -100 });
      expect((await hero.sheet()).values.health).toEqual({ current: 0, max: 10 });
      expect((await hero.send("POST", "/resources/health/bump", { direction: "down" })).status).toBe(422);
      await hero.send("PUT", "/resources/health", { current: 5, max: 7 });
      expect((await hero.sheet()).values.health).toEqual({ current: 5, max: 7 });
      expect(
        (await hero.send("POST", "/resources/ability/bump", { direction: "up" })).body.error,
      ).toMatchObject({
        code: "unprocessable",
        details: { definitionId: "ability" },
      });
      expect((await events()).map(({ kind }) => kind).slice(0, 3)).toEqual([
        "character_resource_set",
        "character_resource_adjusted",
        "character_resource_bumped",
      ]);
    });

    it("lets one of two commands on the same revision through", async () => {
      const set = (value: number) => hero.send("POST", "/fields/ability/set", { value, expectedRevision: 1 });
      const statuses = (await Promise.all([set(12), set(13), set(14)])).map(({ status }) => status);
      expect(statuses.sort()).toEqual([200, 409, 409]);
      expect((await hero.sheet()).revision).toBe(2);
    });
  });

  describe("rolls", () => {
    it("rolls once for a command that is sent several times at once", async () => {
      const command = { expectedRevision: 1, ...key() };
      const answers = await Promise.all([1, 2, 3].map(() => act("check", command)));
      expect(new Set(answers.map(({ body }) => JSON.stringify(body.roll?.rollId))).size).toBe(1);
      expect(answers.map(({ body }) => body)).toEqual([1, 2, 3].map(() => answers[0]?.body));
      const roll = answers[0]?.body.roll as Roll;
      expect(await rollsOf()).toEqual([{ id: roll.rollId, parent_id: null }]);
      expect(await hero.get<Roll>(`/rolls/${roll.rollId}`)).toEqual(roll);
      expect((await events())[0]).toMatchObject({
        kind: "character_action_executed",
        rollId: roll.rollId,
        roll,
      });
      // The rules allow no push of this roll.
      expect((await ada.call("GET", `${hero.path}/rolls/${roll.rollId}/push-options`)).status).toBe(404);
      expect((await hero.send("POST", `/rolls/${roll.rollId}/push`)).status).toBe(404);
    });

    it("pushes a roll once, also when two people press at the same time", async () => {
      const entryId = await carry();
      const root = (await act("sword_pool", { entryId })).body.roll as Roll;
      const push = () => hero.send<CharacterCommandResult>("POST", `/rolls/${root.rollId}/push`);
      const pushes = await Promise.all([push(), push()]);
      expect(pushes.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(pushes.find(({ status }) => status === 409)?.body.error.details).toEqual({
        pushReason: "parent_consumed",
      });
      const child = pushes.find(({ status }) => status === 200)?.body.roll as Roll;
      expect(await rollsOf()).toContainEqual({ id: child.rollId, parent_id: root.rollId });
      expect((await events())[0]).toMatchObject({
        kind: "character_roll_pushed",
        rollId: child.rollId,
        payload: { entryId },
      });
      const options = await hero.get<PushOptions>(`/rolls/${root.rollId}/push-options`);
      expect(options).toMatchObject({ canPush: false, reason: "parent_consumed", eligibleDiceIds: [] });

      await hero.send("PATCH", "", { command: "archive" });
      expect(await hero.get(`/rolls/${child.rollId}/push-options`)).toMatchObject({
        canPush: false,
        reason: "archived",
      });
    });

    it("applies a roll to a resource, the pushed one as well", async () => {
      const entryId = await carry();
      const damage = (await act("sword_damage", { entryId })).body.roll as Roll;
      expect((await events())[0]?.payload).toMatchObject({ actionId: "sword_damage", entryId });
      const { rolls } = await hero.get<ApplicableRolls>("/applicable-rolls");
      expect(rolls).toEqual([{ rollId: damage.rollId, output: damage.output, total: damage.total }]);
      const apply = (rollId: string, direction: string) =>
        hero.send("POST", "/resources/health/apply-roll", { rollId, direction });
      expect((await apply(damage.rollId, "subtract")).status).toBe(200);
      const left = Math.max(0, 10 - damage.total);
      expect((await hero.sheet()).values.health).toEqual({ current: left, max: 10 });
      expect((await events())[0]).toMatchObject({
        kind: "character_roll_applied",
        rollId: null,
        payload: { rollId: damage.rollId, direction: "subtract", delta: -damage.total },
      });
      await db.pool.query("UPDATE rolls SET result = jsonb_set(result, '{total}', '0') WHERE id = $1", [
        damage.rollId,
      ]);
      expect((await apply(damage.rollId, "add")).status).toBe(422);
      const other = await createTestCharacter(ada, versionId);
      const foreign = await other.send("POST", "/resources/health/apply-roll", {
        rollId: damage.rollId,
        direction: "add",
      });
      expect(foreign.status).toBe(404);
    });

    it("deals every card once, also to several draws at once", async () => {
      const draws = await Promise.all(
        [1, 2, 3, 4, 5, 6].map(() => act("read_omens", { expectedRevision: 1 })),
      );
      const cards = draws.flatMap(({ body }) => body.roll?.breakdown.cards?.drawn.map(({ id }) => id) ?? []);
      expect(new Set(cards).size).toBe(12);
      expect((await hero.get<CharacterDecks>("/decks")).decks).toMatchObject([{ total: 12, remaining: 0 }]);
      expect((await act("read_omens")).status).toBe(422);
      // How many cards were drawn is no amount to put on a resource.
      expect((await hero.get<ApplicableRolls>("/applicable-rolls")).rolls).toEqual([]);
      expect((await act("gather_omens")).body).toMatchObject({ revision: 1, roll: null });
      expect((await hero.get<CharacterDecks>("/decks")).decks).toMatchObject([{ remaining: 12 }]);
    });

    it("refuses what only a campaign has, to those who may know the character", async () => {
      const targeted = { targetCharacterId: randomUUID() };
      expect((await act("check", targeted)).status).toBe(400);
      expect((await act("check", { audience: "campaign" })).status).toBe(400);
      expect((await act("check", { audience: "owner_only" })).status).toBe(200);
      const stranger = await hero.send("POST", "/actions/check", { ...targeted, expectedRevision: 1 }, bob);
      expect(stranger.status).toBe(404);
    });
  });

  describe("the character as a whole", () => {
    it("is renamed, archived and recovered", async () => {
      const manage = (command: object) => hero.send("PATCH", "", command);
      expect((await manage({ command: "rename", name: "  Rowan " })).body).toEqual({
        characterId: hero.characterId,
        revision: 2,
        roll: null,
        nominal: null,
      });
      await manage({ command: "archive" });
      expect(await hero.sheet()).toMatchObject({ name: "Rowan", lifecycle: "archived", revision: 3 });
      expect((await hero.send("POST", "/fields/ability/set", { value: 7 })).status).toBe(409);
      expect((await act("check")).status).toBe(409);
      expect((await ada.call("POST", `${hero.path}/duplicate`, key())).status).toBe(409);
      await manage({ command: "recover" });
      expect((await act("check")).status).toBe(200);
      expect((await events()).map(({ kind }) => kind).slice(1, 4)).toEqual([
        "character_recovered",
        "character_archived",
        "character_renamed",
      ]);
    });

    it("goes to another account with its history", async () => {
      const { rollId } = (await act("check")).body.roll as Roll;
      const transfer = (toUserId: string) => hero.send("POST", "/ownership-transfer", { toUserId });
      expect((await transfer(randomUUID())).status).toBe(422);
      const gone = await clientFor(app, "gone");
      await db.pool.query("UPDATE users SET status = 'deleted' WHERE id = $1", [gone.userId]);
      expect((await transfer(gone.userId)).status).toBe(422);

      const command = { toUserId: bob.userId, expectedRevision: 1, ...key() };
      const handed = await hero.send("POST", "/ownership-transfer", command);
      expect(handed).toMatchObject({ status: 200, body: { revision: 2 } });
      expect((await hero.send("POST", "/ownership-transfer", command)).body).toEqual(handed.body);
      expect((await ada.call("GET", hero.path)).status).toBe(404);
      const theirs = testCharacter(bob, hero.characterId);
      expect(await theirs.sheet()).toMatchObject({ ownerId: bob.userId });
      expect(await theirs.get<Roll>(`/rolls/${rollId}`)).toMatchObject({ rollId });
      expect((await theirs.get<CharacterActivity>("/activity")).events).toHaveLength(3);
      expect((await bob.call<CharacterPage>("GET", "/characters")).body.characters).toHaveLength(1);
    });

    it("is copied without its history", async () => {
      await carry({ values: { damage_bonus: 4 } });
      await act("check");
      const command = key();
      const [first, again] = await Promise.all([
        ada.call<{ characterId: string }>("POST", `${hero.path}/duplicate`, command),
        ada.call<{ characterId: string }>("POST", `${hero.path}/duplicate`, command),
      ]);
      expect(first).toMatchObject({ status: 201, body: again.body });
      const copy = testCharacter(ada, first.body.characterId);
      const [original, copied] = await Promise.all([hero.sheet(), copy.sheet()]);
      expect(copied).toMatchObject({ values: original.values, entries: original.entries, revision: 1 });
      expect((await copy.get<CharacterActivity>("/activity")).events).toMatchObject([
        { kind: "character_duplicated", payload: {} },
      ]);
      expect((await copy.get<ApplicableRolls>("/applicable-rolls")).rolls).toEqual([]);
    });

    it("names the items that came, changed and went", async () => {
      const entryId = await carry();
      await hero.send("PATCH", `/entries/${entryId}`, { quantity: 2 });
      const own = randomUUID();
      const rope = { entryId: own, slotId: "inventory", templateId: null, values: { name: "Rope" } };
      await hero.send("POST", "/entries", rope);
      await hero.send("DELETE", `/entries/${own}`);
      expect((await events()).map(({ kind, payload }) => ({ kind, ...payload })).slice(0, 4)).toEqual([
        { kind: "entry_removed", entryId: own, name: "Rope" },
        { kind: "entry_added", entryId: own, name: "Rope" },
        { kind: "entry_updated", entryId, name: "Longsword" },
        { kind: "entry_added", entryId, name: "Longsword" },
      ]);
      // The audit does not keep what a person wrote.
      const { rows } = await db.pool.query("SELECT details FROM audit_log WHERE scope_id = $1", [
        hero.characterId,
      ]);
      expect(JSON.stringify(rows)).not.toContain("Rope");
    });

    it("pages through its activity without losing or repeating anything", async () => {
      const other = await createTestCharacter(ada, versionId, { name: "Bramble" });
      for (let round = 0; round < 4; round++) await act("check");
      await other.send("POST", "/actions/check");
      await act("check");
      const all = (await events()).map(({ eventId }) => eventId);
      const pages = async (path: string) => {
        const seen: PlayedActivity["events"] = [];
        let cursor = "";
        for (;;) {
          const { body } = await ada.call<PlayedActivity>("GET", `${path}?limit=2${cursor}`);
          seen.push(...body.events);
          if (body.nextCursor === null) return seen;
          cursor = `&cursor=${body.nextCursor}`;
        }
      };
      expect((await pages(`${hero.path}/activity`)).map(({ eventId }) => eventId)).toEqual(all);
      expect(all).toHaveLength(6);
      const played = await pages("/characters/activity");
      expect(played.map(({ character }) => character.name).join(" ")).toBe(
        "Aria Bramble Aria Aria Aria Aria Bramble Aria",
      );
      expect((await bob.call<PlayedActivity>("GET", "/characters/activity")).body.events).toEqual([]);
    });
  });
});
