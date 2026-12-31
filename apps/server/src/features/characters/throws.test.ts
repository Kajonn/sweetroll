import type {
  CharacterActivity,
  CharacterCommandResult,
  Preferences,
  PreparedThrow,
  Roll,
  Session,
  TableThrows,
} from "@sweetroll/contracts";
import { derivedTemplateDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import type { SystemDocumentV1 } from "@sweetroll/rules/package";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runMaintenance } from "../../kernel/maintenance.ts";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import {
  createTestCharacter,
  type Failure,
  publishRules,
  type TestCharacter,
  testCharacter,
} from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { type Attempt, settledAt } from "../../testing/dice.ts";

/** Checks, contests, a pool that can be pushed, and rolls that cannot be simulated. */
function rules(): SystemDocumentV1 {
  const document = derivedTemplateDocument();
  const add = (id: string, source: string, more: object = {}) => {
    document.expressions.push({
      id: `${id}_expr`,
      context: "roll",
      resultType: "number",
      source,
      fallback: 0,
    });
    document.actions.push({
      kind: "roll",
      id,
      label: id,
      expressionId: `${id}_expr`,
      inputs: [],
      outputTemplate: "{total}",
      ...more,
    });
  };
  add("attack", "d20 - target.defense", { target: { entityId: "character" } });
  add("counter", "d20 - opposed.total", { respondsTo: true });
  add("swarm", "dice(target.ability, 6)", { target: { entityId: "character" } });
  add("percentile", "d100");
  add("burst", "explode(d6)");
  document.referenceData = structuredClone(emberRoadDocument.referenceData);
  document.decks = structuredClone(emberRoadDocument.decks ?? []);
  const draw = structuredClone(emberRoadDocument.actions.filter(({ kind }) => kind === "draw"));
  document.actions.push(...draw);
  const shown = [
    ...["damage", "attack", "counter", "swarm", "percentile", "burst"],
    ...draw.map(({ id }) => id),
  ];
  document.sheets[0]?.sections[0]?.elements.push(
    ...shown.map((id) => ({ kind: "action" as const, id: `${id}_element`, actionId: id })),
  );
  return document;
}

type Reply<T> = { status: number; body: T & Failure };
/** In short, how a call ended. */
const outcome = ({ status, body }: Reply<object>) => {
  if (status === 200) return "rolled";
  const { code, details } = body.error;
  return `${status} ${details?.latestRevision === undefined ? code : "stale"}`;
};

describe.skipIf(!hasTestDatabase)("throwing simulated dice", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let versionId: string;
  let ada: TestClient;
  let hero: TestCharacter;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, simulatedDice: true }));
    ({ versionId } = await publishRules(db.pool, await clientFor(app, "author"), rules()));
    ada = await clientFor(app, "ada");
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    hero = await createTestCharacter(ada, versionId, { initialValues: { ability: 6, modifier: 2 } });
  });

  const action = (actionId: string, more: object = {}) => ({
    kind: "executeAction",
    actionId,
    inputs: {},
    expectedRevision: 1,
    ...key(),
    ...more,
  });
  const prepare = (body: object, { who = ada, by = hero } = {}) =>
    who.call<PreparedThrow & Failure>("POST", `${by.path}/physical-rolls`, body);
  async function thrown(body: object, on: { who?: TestClient; by?: TestCharacter } = {}): Promise<Attempt> {
    const { status, body: answer } = await prepare(body, on);
    if (status !== 200 || answer.attempt === null) throw new Error(JSON.stringify(answer));
    return answer.attempt;
  }
  const settle = (attempt: Attempt, value: number, { who = ada, by = hero, sent = {} } = {}) =>
    who.call<CharacterCommandResult & Failure>(
      "POST",
      `${by.path}/physical-rolls/${attempt.attemptId}/complete`,
      { ...settledAt(attempt, value), ...sent },
    );
  /** The ordinary command that a throw stands for. */
  const ordinary = ({ kind: _kind, actionId, ...body }: ReturnType<typeof action>, by = hero) =>
    ada.call<CharacterCommandResult & Failure>("POST", `${by.path}/actions/${actionId}`, body);
  const rollsOf = async ({ characterId } = hero) =>
    (await db.pool.query<{ id: string }>("SELECT id FROM rolls WHERE character_id = $1", [characterId])).rows;

  describe("preparing", () => {
    it("tells which dice fall, how they are thrown, and until when", async () => {
      const { body: colored } = await ada.call<Preferences>("PATCH", "/session/preferences", {
        diceColor: "#aa3322",
        ...key(),
      });
      const { status, body } = await prepare(action("check", { inputs: { bonus: 2 } }));
      expect(status).toBe(200);
      const { attempt, serverTime } = body;
      expect(attempt).toMatchObject({
        audience: "owner_only",
        color: colored.diceColor,
        dice: [{ sides: 20 }],
        launch: { version: "rapier-v2", bodies: [{}] },
      });
      const from = (time = "") => Date.parse(time) - Date.parse(serverTime);
      expect([from(attempt?.launch.startsAt), from(attempt?.expiresAt)]).toEqual([200, 60_000]);
      // Nothing has been rolled yet.
      expect(await rollsOf()).toEqual([]);
      expect((await hero.sheet()).revision).toBe(1);
    });

    it("gives one throw to a request that is sent several times at once", async () => {
      const request = action("check");
      const answers = await Promise.all([1, 2, 3].map(() => prepare(request)));
      const attempts = answers.map(({ body }) => body.attempt);
      expect(attempts[0]?.attemptId).toBeDefined();
      expect(attempts).toEqual([1, 2, 3].map(() => attempts[0]));
      expect(outcome(await prepare({ ...request, inputs: { bonus: 3 } }))).toBe("409 idempotency_mismatch");
    });

    it.each([
      ["draws cards", "read_omens"],
      ["rolls nothing", "damage"],
      ["has a die that no throw can show", "percentile"],
      ["rolls as many dice as the first ones ask for", "burst"],
    ])("leaves it to an ordinary roll when it %s", async (_what, actionId) => {
      const { status, body } = await prepare(
        action(
          actionId === "draw" ? (rules().actions.find(({ kind }) => kind === "draw")?.id ?? "") : actionId,
        ),
      );
      expect([status, body.attempt]).toEqual([200, null]);
    });

    it("refuses what cannot be rolled", async () => {
      const refused = async (body: object, on = {}) => outcome(await prepare(body, on));
      expect(await refused(action("heal"))).toBe("422 unprocessable");
      expect(await refused(action("nothing"))).toBe("422 unprocessable");
      expect(await refused(action("check", { inputs: { bonus: "many" } }))).toBe("422 unprocessable");
      expect(await refused(action("check", { expectedRevision: 2 }))).toBe("409 stale");
      expect(await refused(action("check", { audience: "campaign" }))).toBe("400 bad_request");
      expect(await refused(action("check"), { who: await clientFor(app, "eve") })).toBe("404 not_found");
      await hero.send("PATCH", "", { command: "archive" });
      expect(await refused(action("check", { expectedRevision: 2 }))).toBe("409 conflict");
    });

    it("prepares nothing on a server without simulated dice", async () => {
      const { app: plain } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS });
      const offered = async (from: FastifyInstance) => {
        const { body } = await (await clientFor(from, "tam")).call<Session>("GET", "/session");
        return body.state === "authenticated" && body.simulatedDice;
      };
      expect([await offered(app), await offered(plain)]).toEqual([true, false]);
      const tam = await clientFor(plain, "tam");
      const by = await createTestCharacter(tam, versionId);
      const { status, body } = await prepare(action("check"), { who: tam, by });
      expect([status, body.attempt]).toEqual([200, null]);
      await plain.close();
    });
  });

  describe("settling", () => {
    it("rolls what the dice show, once, under the ID of the throw", async () => {
      const attempt = await thrown(action("check", { inputs: { bonus: 2 } }));
      const answers = await Promise.all([1, 2, 3].map(() => settle(attempt, 17)));
      expect(answers.map(outcome)).toEqual(["rolled", "rolled", "rolled"]);
      const roll = answers[0]?.body.roll as Roll;
      expect(answers.map(({ body }) => body.roll)).toEqual([roll, roll, roll]);
      expect(roll).toMatchObject({ rollId: attempt.attemptId, actionId: "check", audience: "owner_only" });
      expect(await rollsOf()).toEqual([{ id: attempt.attemptId }]);
      const { events } = await hero.get<CharacterActivity>("/activity");
      expect(events[0]).toMatchObject({ kind: "character_action_executed", rollId: roll.rollId, roll });

      const lower = await settle(await thrown(action("check", { inputs: { bonus: 2 } })), 4);
      expect(roll.total - (lower.body.roll?.total ?? 0)).toBe(13);
      // The dice of a throw lie as they lie.
      expect(outcome(await settle(attempt, 18))).toBe("409 idempotency_mismatch");
    });

    it("takes only the dice of the throw, as they lie, from whoever threw them", async () => {
      const attempt = await thrown(action("check"));
      const { dice } = settledAt(attempt, 17);
      const sending = async (sent: object, who = ada) => outcome(await settle(attempt, 17, { sent, who }));
      expect(await sending({ dice: dice.map((die) => ({ ...die, value: 16 })) })).toBe("400 bad_request");
      expect(await sending({ dice: dice.map((die) => ({ ...die, id: "another" })) })).toBe("400 bad_request");
      expect(await sending({ dice: [...dice, ...dice] })).toBe("400 bad_request");
      expect(await sending({ tick: 0 })).toBe("400 bad_request");
      expect(await sending({}, await clientFor(app, "eve"))).toBe("404 not_found");
      expect(outcome(await settle({ ...attempt, attemptId: crypto.randomUUID() }, 17))).toBe("404 not_found");
      expect(await rollsOf()).toEqual([]);
      expect(await sending({})).toBe("rolled");
    });

    it("counts for the ordinary command with the same key, and the other way around", async () => {
      const first = action("check");
      expect(outcome(await settle(await thrown(first), 12))).toBe("rolled");
      expect(outcome(await ordinary(first))).toBe("409 idempotency_mismatch");

      const second = action("check");
      const unfinished = await thrown(second);
      expect(outcome(await ordinary(second))).toBe("rolled");
      expect(outcome(await settle(unfinished, 20))).toBe("409 idempotency_mismatch");

      const third = action("check");
      const racing = await thrown(third);
      const both = await Promise.all([settle(racing, 20), ordinary(third)]);
      expect(both.map(outcome).sort()).toEqual(["409 idempotency_mismatch", "rolled"]);
      expect(await rollsOf()).toHaveLength(3);
    });

    it("comes too late after a minute, unless the roll was made", async () => {
      const [late, inTime] = [action("check"), action("check")];
      const attempts = [await thrown(late), await thrown(inTime)] as const;
      const { body } = await settle(attempts[1], 9);
      await db.pool.query("UPDATE throws SET expires_at = now() WHERE character_id = $1", [hero.characterId]);
      expect(outcome(await settle(attempts[0], 9))).toBe("409 conflict");
      expect(outcome(await prepare(late))).toBe("409 conflict");
      expect((await settle(attempts[1], 9)).body).toEqual(body);
      // The ordinary command still works with the key.
      expect(outcome(await ordinary(late))).toBe("rolled");
    });

    it("rolls nothing when the character changed in the meantime", async () => {
      const attempt = await thrown(action("check"));
      await hero.send("POST", "/fields/ability/set", { value: 12 });
      expect(outcome(await settle(attempt, 9))).toBe("409 stale");
      expect(await rollsOf()).toEqual([]);
    });

    it("pushes a roll once", async () => {
      const entryId = crypto.randomUUID();
      await hero.send("POST", "/entries", { entryId, slotId: "inventory", templateId: "sword" });
      const pool = await thrown(action("sword_pool", { entryId, expectedRevision: 2 }));
      expect(pool.dice.map(({ sides }) => sides)).toEqual([6, 6, 6, 6, 6, 6]);
      const root = (await settle(pool, 3)).body.roll as Roll;
      expect(root.total).toBe(0);
      const push = () => ({
        kind: "pushRoll",
        parentRollId: root.rollId,
        expectedRevision: 2,
        ...key(),
      });
      const [one, two] = [await thrown(push()), await thrown(push())];
      const answers = await Promise.all([settle(one, 6), settle(two, 6)]);
      expect(answers.map(outcome).sort()).toEqual(["409 conflict", "rolled"]);
      const child = answers.find(({ status }) => status === 200)?.body.roll;
      expect(child).toMatchObject({ total: 6, push: { attempt: 1 } });
      expect(outcome(await prepare(push()))).toBe("409 conflict");
    });

    it("forgets a throw a week later, and keeps its roll", async () => {
      const attempt = await thrown(action("check"));
      await settle(attempt, 9);
      const deps = { pool: db.pool, assets: { sweep: async () => 0 }, reportError: () => {} };
      const left = async (days: number) => {
        await runMaintenance(deps, new Date(Date.now() + days * 86_400_000));
        const { rowCount } = await db.pool.query("SELECT 1 FROM throws WHERE id = $1", [attempt.attemptId]);
        return rowCount;
      };
      expect([await left(6), await left(8)]).toEqual([1, 0]);
      expect(await rollsOf()).toHaveLength(1);
      // The run also ended the sign-in.
      ada = await clientFor(app, "ada");
    });
  });

  describe("at a table", () => {
    let gm: TestClient;
    let mara: TestClient;
    let tam: TestClient;
    let table: TestTable;
    let hers: TestCharacter;
    let his: TestCharacter;

    beforeAll(async () => {
      [gm, mara, tam] = await Promise.all([
        clientFor(app, "gm"),
        clientFor(app, "mara"),
        clientFor(app, "tam"),
      ]);
      table = await openTestTable(gm, versionId);
      for (const player of [mara, tam]) await table.join(player);
      [hers, his] = [await bring(mara), await bring(tam)];
    });
    async function bring(player: TestClient): Promise<TestCharacter> {
      const { status, body } = await table.send<{ characterId: string }>(
        "POST",
        "/characters",
        { name: "Mara's", entityDefinitionId: "character", controllerUserIds: [player.userId] },
        player,
      );
      expect(status).toBe(201);
      return testCharacter(player, body.characterId);
    }
    const throwsSeen = async (who: TestClient) =>
      (await table.get<TableThrows>("/physical-rolls", who)).throws;
    const seenBy = async ({ attemptId }: Attempt) => {
      const lists = await Promise.all([gm, mara, tam].map(throwsSeen));
      return lists.map((throws) => throws.some((other) => other.attemptId === attemptId));
    };
    /** At the revision of the character as it is now. */
    const now = async (actionId: string, more: object = {}, by = hers) =>
      action(actionId, { expectedRevision: (await by.sheet()).revision, ...more });

    it("shows a throw to who may see its roll, before and after it settles", async () => {
      const on = { who: mara, by: hers };
      const open = await thrown(await now("check"), on);
      const toGms = await thrown(await now("check", { audience: "gm_only" }), on);
      const own = await thrown(await now("check", { audience: "owner_only" }), on);
      const seen = async () => [await seenBy(open), await seenBy(toGms), await seenBy(own)];
      const wanted = [
        [true, true, true],
        [true, true, false],
        [false, true, false],
      ];
      expect(await seen()).toEqual(wanted);
      expect((await throwsSeen(tam))[0]).toEqual({
        ...open,
        actorId: mara.userId,
        characterId: hers.characterId,
        settled: null,
      });
      for (const attempt of [open, toGms, own]) {
        expect(outcome(await settle(attempt, 11, on))).toBe("rolled");
      }
      expect(await seen()).toEqual(wanted);
      expect((await throwsSeen(tam))[0]?.settled).toEqual({ ...settledAt(open, 11), rollId: open.attemptId });
      await db.pool.query("UPDATE throws SET expires_at = now() WHERE id = $1", [open.attemptId]);
      expect(await seenBy(open)).toEqual([false, false, false]);
    });

    it("shows the push of a roll to who sees that roll, whoever pushes", async () => {
      const entryId = crypto.randomUUID();
      await hers.send("POST", "/entries", { entryId, slotId: "inventory", templateId: "sword" });
      await hers.send("POST", "/fields/ability/set", { value: 3 });
      const mine = { who: mara, by: hers };
      const secret = await thrown(await now("sword_pool", { entryId, audience: "gm_only" }), mine);
      await settle(secret, 2, mine);
      const { revision: expectedRevision } = await hers.sheet();
      const push = { kind: "pushRoll", parentRollId: secret.attemptId, expectedRevision, ...key() };
      const pushed = await thrown(push, { who: gm, by: hers });
      expect(pushed.audience).toBe("gm_only");
      expect(await seenBy(pushed)).toEqual([true, true, false]);
      expect(outcome(await settle(pushed, 6, { who: gm, by: hers }))).toBe("rolled");
    });

    it("rolls against others, and answers no roll twice", async () => {
      const on = { who: mara, by: hers };
      const attack = await thrown(await now("attack", { targetCharacterId: his.characterId }), on);
      const roll = (await settle(attack, 15, on)).body.roll as Roll;
      const back = { who: tam, by: his };
      const answer = () => now("counter", { respondsTo: roll.rollId }, his);
      const [one, two] = [await thrown(await answer(), back), await thrown(await answer(), back)];
      const answers = [await settle(one, 9, back), await settle(two, 9, back)];
      expect(answers.map(outcome)).toEqual(["rolled", "409 conflict"]);
      expect(answers[0]?.body.roll?.total).toBe(9 - roll.total);
    });

    it("rolls nothing when the target asks for other dice by now", async () => {
      const on = { who: mara, by: hers };
      await his.send("POST", "/fields/ability/set", { value: 4 });
      const swarm = await thrown(await now("swarm", { targetCharacterId: his.characterId }), on);
      expect(swarm.dice).toHaveLength(4);
      await his.send("POST", "/fields/ability/set", { value: 5 });
      expect(outcome(await settle(swarm, 2, on))).toBe("409 conflict");
      expect(await throwsSeen(gm)).toContainEqual(expect.objectContaining({ settled: null }));
    });

    it("does not follow a character that leaves the table", async () => {
      const on = { who: mara, by: hers };
      const attempt = await thrown(await now("check"), on);
      await db.pool.query("UPDATE throws SET campaign_id = NULL WHERE id = $1", [attempt.attemptId]);
      expect(outcome(await settle(attempt, 9, on))).toBe("404 not_found");
      await table.remove(tam);
      expect(outcome(await prepare(await now("check"), { who: tam, by: hers }))).toBe("404 not_found");
    });
  });
});
