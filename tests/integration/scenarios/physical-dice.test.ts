import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { faceNormals } from "../../../src/systems/physical-dice/normals.js";
import { openTable, tableScopes } from "./campaign.js";
import { either, scenario, type ScenarioActor, target } from "./runner.js";

/** Simulated dice: the server prepares a throw, a client lets it settle, and the settled faces are the roll. */
type Die = { id: string; groupId: string; sides: number };
type Body = { position: object; orientation: object; linearVelocity: object; angularVelocity: object };
type Attempt = {
  attemptId: string; audience: string; color: string; expiresAt: string; dice: Die[];
  launch: { version: string; seed: number; startsAt: string; bodies: Body[] };
};
type Prepared = { attempt: Attempt | null; serverTime: string };
type Roll = { total: number; audience: string; actionId: string };
type Rolled = { roll: Roll | null };

const key = () => ({ idempotencyKey: randomUUID() });
/** The current app wraps the answer to a session. */
const rolled = (reply: { result: Rolled } & Rolled): Roll => either(reply.result, reply).roll!;

/** What the others at the table see of a throw; settled, it has the dice as they lie and the roll it became. */
type Thrown = { attemptId: string; actorId: string; characterId: string; color: string; dice: Die[]; launch: Attempt["launch"] };
type Settled = { tick: number; dice: unknown[]; rollId: string };
/** The current app sends the throws on a stream of their own; the rewrite answers them to a read (decision W37). */
const watch = async (who: ScenarioActor, campaign: `/${string}`, attemptId: string) => {
  const mine = (thrown: { attemptId: string }) => thrown.attemptId === attemptId;
  if (target === "old") {
    const stream = await who.browser.events(`${campaign}/physical-rolls/events`);
    return { started: () => stream.find<Thrown>("roll.started", mine), finished: () => stream.find<Settled & Thrown>("roll.finished", mine) };
  }
  const read = async () => {
    const { throws } = await who.browser.json<{ throws: Array<Thrown & { settled: Settled | null }> }>(`GET ${campaign}/physical-rolls`);
    return throws.find(mine)!;
  };
  return { started: read, finished: async () => (await read()).settled! };
};

/** The turn that brings the face of a d20 with this value to the top. */
function showing(value: number) {
  const [x, y, z] = faceNormals[20][value - 1]!;
  // Halfway between the face and up; a face that points straight down turns over.
  const [qx, qy, qw] = z < -0.999999 ? [1, 0, 0] : [y, -x, 1 + z];
  const length = Math.hypot(qx, qy, qw);
  return { x: qx / length, y: qy / length, z: 0, w: qw / length };
}

const settle = (dice: readonly Die[], value: number) => ({
  tick: 180,
  dice: dice.map(({ id }) => ({ id, value, orientation: showing(value), position: { x: 0, y: 0, z: 1 } })),
});

scenario("simulated dice: a throw is prepared, settles and becomes one roll", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const player = await actor("bob", tableScopes);
  const table = await openTable(gm, versionId, "River Keep");
  await table.join(player);
  const hero = await table.create("Mara Flint", [player.actorId]);
  const throws = `/characters/${hero.characterId}/physical-rolls` as const;
  const check = (audience: string) => ({
    kind: "executeAction", actionId: "check", inputs: { bonus: 2 }, audience, expectedRevision: hero.revision, ...key(),
  });
  const prepare = (who: ScenarioActor, body: object) => who.browser.json<Prepared>(`POST ${throws}`, body);

  await phase("Prepare");
  const request = check("campaign");
  const { attempt, serverTime } = await prepare(player, request);
  expect(attempt).toMatchObject({
    attemptId: expect.any(String), audience: "campaign", color: expect.stringMatching(/^#[0-9A-Fa-f]{6}$/),
    dice: [{ sides: 20 }], launch: { version: "rapier-v2", seed: expect.any(Number) },
  });
  const { attemptId, dice, launch, expiresAt } = attempt!;
  expect(launch.bodies).toHaveLength(1);
  // There is time to load the dice before the throw begins, and a minute to settle.
  expect(Date.parse(launch.startsAt)).toBeGreaterThan(Date.parse(serverTime) - 1_000);
  expect(Date.parse(expiresAt) - Date.parse(serverTime)).toBeGreaterThan(50_000);
  expect((await prepare(player, request)).attempt).toEqual(attempt);
  await player.browser.status(`POST ${throws}`, 409, { ...request, inputs: { bonus: 3 } });
  await player.browser.status(`POST ${throws}`, 409, { ...check("campaign"), expectedRevision: hero.revision + 1 });
  // What cannot be rolled cannot be thrown.
  await player.browser.status(`POST ${throws}`, 422, { ...check("campaign"), actionId: "damage", inputs: {} });

  const seen = await watch(gm, table.path, attemptId);
  const { color } = attempt!;
  expect(await seen.started()).toMatchObject({ attemptId, actorId: player.actorId, characterId: hero.characterId, color, dice, launch });

  await phase("Settle");
  const complete = `${throws}/${attemptId}/complete` as const;
  await gm.browser.status(`POST ${complete}`, 404, settle(dice, 17));
  const tilted = settle(dice, 17);
  await player.browser.status(`POST ${complete}`, 400, { ...tilted, dice: tilted.dice.map((die) => ({ ...die, value: 16 })) });
  await player.browser.status(`POST ${complete}`, 400, { ...tilted, dice: tilted.dice.map((die) => ({ ...die, id: "another" })) });
  const roll = rolled(await player.browser.json(`POST ${complete}`, tilted));
  expect(roll).toMatchObject({ actionId: "check", audience: "campaign" });
  expect(rolled(await player.browser.json(`POST ${complete}`, tilted))).toEqual(roll);

  expect(await seen.finished()).toMatchObject({ ...tilted, rollId: expect.any(String) });

  await phase("Fall back");
  // A client whose throw cannot finish rolls the ordinary way with the same key. Either way counts, never both.
  const action = `POST /characters/${hero.characterId}/actions/check` as const;
  const ordinary = ({ kind: _kind, actionId: _actionId, ...body }: ReturnType<typeof check>) => body;
  expect((await player.browser.refused(action, 409, ordinary(request))).code).toBe("idempotency_mismatch");
  const stuck = check("campaign");
  const unfinished = (await prepare(player, stuck)).attempt!;
  expect(rolled(await player.browser.json(action, ordinary(stuck)))).toMatchObject({ actionId: "check", audience: "campaign" });
  await player.browser.status(`POST ${throws}/${unfinished.attemptId}/complete`, 409, settle(unfinished.dice, 20));

  await phase("The die decides");
  const again = (await prepare(player, check("owner_only"))).attempt!;
  const lower = rolled(await player.browser.json(`POST ${throws}/${again.attemptId}/complete`, settle(again.dice, 4)));
  expect([roll.total - lower.total, lower.audience]).toEqual([13, "owner_only"]);
  const feed = await gm.json<{ events: Array<{ kind: string }> }>(`GET ${table.path}/activity?limit=100`);
  expect(feed.events.filter((event) => event.kind === "roll_executed")).toHaveLength(2);
}, { targets: ["old", "next"] });
