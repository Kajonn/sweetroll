import { randomUUID } from "node:crypto";
import type {
  Campaign,
  CampaignTemplate,
  Change,
  Content,
  InvitationReview,
  Media,
  PreparedThrow,
  Proposal,
  SceneState,
} from "@sweetroll/contracts";
import { emberRoadDocument } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type ChangeHub, startChangeHub } from "../kernel/change-hub.ts";
import { announce, type Topic } from "../kernel/changes.ts";
import { withTransaction } from "../platform/transactions.ts";
import {
  buildTestApi,
  clientFor,
  GENEROUS_LIMITS,
  issueToken,
  key,
  type TestClient,
} from "../testing/api.ts";
import { openTestTable, type TestTable } from "../testing/campaigns.ts";
import {
  createTestCharacter,
  publishRules,
  type TestCharacter,
  testCharacter,
} from "../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { settledAt } from "../testing/dice.ts";
import { createTestAssets, picture, type TestAssets } from "../testing/images.ts";
import { type Following, follow, serve } from "../testing/streams.ts";

// Who hears of what on the streams, at a table with two GMs and three
// players. That something exists can be a secret, so for every kind of thing
// the ones who hear of it are the ones who see it, or did until now.

const PEOPLE = ["gm", "co", "mara", "tam", "eve"] as const;
type Person = (typeof PEOPLE)[number];
const GMS: readonly Person[] = ["gm", "co"];
/** For a machine that runs every other test at the same time. */
const PATIENCE = { timeout: 5_000 };

describe.skipIf(!hasTestDatabase)("following changes", () => {
  let db: TestDatabase;
  let hub: ChangeHub;
  let app: FastifyInstance;
  let assets: TestAssets;
  let base: string;
  let people: Record<Person, TestClient>;
  let versionId: string;
  let table: TestTable;
  let hero: TestCharacter;
  let png: string;
  const following: Following[] = [];

  async function made<T>(answer: Promise<{ status: number; body: T }>): Promise<T> {
    const { status, body } = await answer;
    if (status >= 300) throw new Error(`answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }

  async function watch(path: string, headers: Record<string, string>): Promise<Following> {
    const stream = await follow(`${base}${path}/events`, headers);
    following.push(stream);
    return stream;
  }
  /** Waits until the hub passed on all that was announced before: it hears everything in order. */
  async function caughtUp(): Promise<void> {
    const topic: Topic = `campaign:${randomUUID()}`;
    const heard = Promise.withResolvers<void>();
    const end = hub.listen([topic], { hear: () => heard.resolve(), lost: () => heard.reject() });
    await withTransaction(db.pool, (tx) =>
      announce(tx, [{ topic, type: "campaign", id: topic, to: "everyone" }]),
    );
    await heard.promise;
    end?.();
  }
  /** Follows something as someone who may, from the first `ready` on. */
  async function watchAs({ cookie }: TestClient, path: string): Promise<Following> {
    await caughtUp();
    const stream = await watch(path, { cookie });
    expect([stream.status, stream.refusal]).toEqual([200, undefined]);
    await vi.waitFor(() => expect(stream.events).toEqual([{ event: "ready", data: {} }]));
    return stream;
  }

  const changes = ({ events }: Following) =>
    events.filter(({ event }) => event === "change").map(({ data }) => data as Change);

  /** Changes the campaign, which everyone hears: what was announced before it has arrived by then. */
  async function settle(streams: readonly Following[], at = table): Promise<void> {
    const { revision } = await made(at.send<Campaign>("PATCH", "", { title: "River Keep" }));
    const heard = (stream: Following) =>
      changes(stream).some((change) => change.type === "campaign" && change.revision === revision);
    await vi.waitFor(() => expect(streams.every(heard)).toBe(true), PATIENCE);
  }

  /** Lets something happen, and says who heard of which kind of thing at the table. */
  async function heardAfter(act: () => Promise<unknown>, path = table.path) {
    const streams = await Promise.all(PEOPLE.map((name) => watchAs(people[name], path)));
    await act();
    await settle(streams);
    const heard: Partial<Record<Change["type"], Person[]>> = {};
    for (const [index, stream] of streams.entries()) {
      const types = new Set(changes(stream).map(({ type }) => type));
      types.delete("campaign");
      for (const type of types) {
        heard[type] = [...(heard[type] ?? []), PEOPLE[index] as Person];
      }
    }
    return heard;
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    const reportError = (error: unknown) => {
      throw error;
    };
    assets = await createTestAssets(db.pool);
    hub = await startChangeHub({ databaseUrl: db.url, reportError });
    ({ app } = await buildTestApi(db.pool, {
      rateLimits: GENEROUS_LIMITS,
      assets: assets.store,
      hub,
      simulatedDice: true,
      streams: { sweepMs: 50 },
    }));
    base = await serve(app);
    const clients = await Promise.all(PEOPLE.map((name) => clientFor(app, name)));
    people = Object.fromEntries(PEOPLE.map((name, index) => [name, clients[index]])) as typeof people;
    const { gm, co, mara, tam, eve } = people;
    ({ versionId } = await publishRules(db.pool, gm, emberRoadDocument));
    table = await openTestTable(gm, versionId);
    await table.join(co, "co_gm");
    for (const player of [mara, tam, eve]) await table.join(player);
    const { characterId } = await made(
      table.send<{ characterId: string }>(
        "POST",
        "/characters",
        { name: "Mara's", entityDefinitionId: "character", controllerUserIds: [mara.userId] },
        mara,
      ),
    );
    hero = testCharacter(mara, characterId);
    png = (await picture("#336699")).toString("base64");
  });

  afterEach(() => {
    for (const stream of following.splice(0)) stream.close();
  });

  afterAll(async () => {
    await app?.close();
    await hub?.close();
    await assets?.remove();
    await db?.drop();
  });

  const note = (audience: string, more: object = {}) =>
    made(
      people.gm.call<Content>("POST", `${table.path}/content`, {
        title: "The bridge",
        audience,
        ...more,
        ...key(),
      }),
    );

  it("starts with ready and is not kept anywhere", async () => {
    const stream = await watchAs(people.mara, table.path);

    expect(stream.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(stream.headers.get("cache-control")).toBe("private, no-store");
    expect(stream.headers.get("x-accel-buffering")).toBe("no");
  });

  it("tells everyone that the campaign changed, with its revision", async () => {
    const streams = await Promise.all(PEOPLE.map((name) => watchAs(people[name], table.path)));
    const { revision } = await made(table.send<Campaign>("PATCH", "", { title: "Reed Keep" }));

    const change = { type: "campaign", id: table.campaignId, revision };
    for (const stream of streams) await vi.waitFor(() => expect(changes(stream)).toEqual([change]));
  });

  it.each([
    ["all_players", PEOPLE],
    ["selected_players", [...GMS, "tam"]],
    ["gm_only", GMS],
  ])("tells of a note for %s who reads it", async (audience, readers) => {
    const { tam } = people;
    const named = audience === "selected_players" && { grantedUserIds: [tam.userId] };
    expect(await heardAfter(() => note(audience, named || {}))).toEqual({ content: readers });
  });

  it("tells of a player's own note only them", async () => {
    const write = () =>
      made(
        people.mara.call("POST", `${table.path}/content`, {
          title: "I took the coin",
          audience: "owner_only",
          ...key(),
        }),
      );
    expect(await heardAfter(write)).toEqual({ content: ["mara"] });
  });

  it("tells who read a note until now that it is gone, and nobody who never did", async () => {
    const { gm, tam } = people;
    const { contentId, revision } = await note("selected_players", { grantedUserIds: [tam.userId] });
    const hide = () =>
      made(gm.call("DELETE", `/content/${contentId}`, { expectedContentRevision: revision, ...key() }));
    expect(await heardAfter(hide)).toEqual({ content: [...GMS, "tam"] });
  });

  it("tells who reads a note that it is for someone else now", async () => {
    const { gm, tam, eve } = people;
    const { contentId, revision } = await note("selected_players", { grantedUserIds: [tam.userId] });
    const share = () =>
      made(
        gm.call("POST", `/content/${contentId}/grants`, {
          grantedUserIds: [eve.userId],
          expectedContentRevision: revision,
          ...key(),
        }),
      );
    expect(await heardAfter(share)).toEqual({ content: [...GMS, "tam", "eve"] });
  });

  it("tells of a template who sees it, and who no longer does", async () => {
    const { gm } = people;
    let template: CampaignTemplate | undefined;
    const create = async () => {
      template = await made(
        gm.call<CampaignTemplate>("POST", `${table.path}/item-templates`, {
          kind: "item",
          audience: "all_players",
          content: { name: "Lantern" },
          ...key(),
        }),
      );
    };
    expect(await heardAfter(create)).toEqual({ template: PEOPLE });
    const share = () =>
      made(
        gm.call("POST", `${table.path}/item-templates/${template?.templateId}/sharing`, {
          audience: "gm_only",
          grants: [],
          expectedTemplateRevision: template?.revision,
          ...key(),
        }),
      );
    expect(await heardAfter(share)).toEqual({ template: PEOPLE });
  });

  it("tells of a suggestion the GMs and who made it, and of the approved template everyone", async () => {
    const { gm, mara } = people;
    let proposal: Proposal | undefined;
    const suggest = async () => {
      proposal = await made(
        mara.call<Proposal>("POST", `${table.path}/item-proposals`, {
          kind: "item",
          content: { name: "Rope" },
          ...key(),
        }),
      );
    };
    expect(await heardAfter(suggest)).toEqual({ proposal: [...GMS, "mara"] });
    const approve = () =>
      made(
        gm.call("POST", `${table.path}/item-proposals/${proposal?.proposalId}/approve`, {
          expectedProposalRevision: proposal?.revision,
          ...key(),
        }),
      );
    expect(await heardAfter(approve)).toEqual({ proposal: [...GMS, "mara"], template: PEOPLE });
  });

  it("tells of invitations and scene images only the GMs", async () => {
    const act = async () => {
      await made(table.send("POST", "/invitations", { intendedRole: "player" }));
      await made(
        people.co.call("POST", `${table.path}/images`, {
          name: "Yard",
          contentType: "image/png",
          dataBase64: png,
          ...key(),
        }),
      );
    };
    expect(await heardAfter(act)).toEqual({ invitation: GMS, image: GMS });
  });

  it("tells of a scene only the GMs, whatever a player could see of it on a display", async () => {
    const { gm } = people;
    const { fileId } = await made(
      gm.call<Media>("POST", `${table.path}/images`, {
        name: "Crypt",
        contentType: "image/png",
        dataBase64: png,
        ...key(),
      }),
    );
    const act = async () => {
      const { sceneId } = await made(
        gm.call<SceneState>("POST", `${table.path}/scenes`, { backgroundFileId: fileId, ...key() }),
      );
      const op = { mode: "reveal", runs: [{ x: 0.5, y: 0.5, r: 1 }] };
      await made(gm.call("POST", `/scenes/${sceneId}/fog-edits`, { op, expectedSceneRevision: 1, ...key() }));
    };
    expect(await heardAfter(act)).toEqual({ scene: GMS });
  });

  it("tells of a character the GMs and who plays it", async () => {
    const hurt = () => made(hero.send("POST", "/resources/health/bump", { direction: "down" }));
    expect(await heardAfter(hurt)).toEqual({ character: [...GMS, "mara"] });
  });

  it("tells of a character whom it is offered to", async () => {
    const { tam } = people;
    const offer = async () => {
      const { revision } = await hero.sheet();
      await made(
        table.send("POST", `/characters/${hero.characterId}/assign`, {
          controllerUserIds: [people.mara.userId],
          designateClaimants: [tam.userId],
          expectedCharacterRevision: revision,
        }),
      );
    };
    expect(await heardAfter(offer)).toEqual({ character: [...GMS, "mara", "tam"] });
  });

  it.each([
    ["campaign", PEOPLE],
    ["gm_only", [...GMS, "mara"]],
    ["owner_only", ["mara"]],
  ])("tells of a roll for %s who sees it", async (audience, readers) => {
    const roll = () => made(hero.send("POST", "/actions/check", { audience }));
    const { roll: heard, ...more } = await heardAfter(roll);
    expect(heard).toEqual(readers);
    // A roll by itself is no change of the character.
    expect(more).toEqual({});
  });

  it("tells of a throw of simulated dice who may see its roll, when it begins and when it lies", async () => {
    const { revision: expectedRevision } = await hero.sheet();
    const wanted = { kind: "executeAction", actionId: "check", inputs: {}, audience: "gm_only" };
    let attempt: PreparedThrow["attempt"] = null;
    const begin = async () => {
      const body = { ...wanted, expectedRevision, ...key() };
      const answer = people.mara.call<PreparedThrow>("POST", `${hero.path}/physical-rolls`, body);
      ({ attempt } = await made(answer));
    };
    expect(await heardAfter(begin)).toEqual({ physical_roll: [...GMS, "mara"] });
    const finish = async () => {
      if (attempt === null) throw new Error("There is no throw.");
      const path = `${hero.path}/physical-rolls/${attempt.attemptId}/complete`;
      await made(people.mara.call("POST", path, settledAt(attempt, 1)));
    };
    const heard = [...GMS, "mara"];
    expect(await heardAfter(finish)).toEqual({ physical_roll: heard, roll: heard });
  });

  it("tells everyone of drawn cards", async () => {
    const draw = () => made(hero.send("POST", "/actions/read_omens", { audience: "gm_only" }));
    expect(await heardAfter(draw)).toEqual({ decks: PEOPLE, roll: [...GMS, "mara"] });
  });

  it("follows one character: its changes, its rolls, and the campaign that it is in", async () => {
    const { mara, gm, tam } = people;
    const { characterId } = await made(
      table.send<{ characterId: string }>(
        "POST",
        "/characters",
        { name: "Tam's", entityDefinitionId: "character", controllerUserIds: [tam.userId] },
        tam,
      ),
    );
    const other = testCharacter(tam, characterId);
    const streams = await Promise.all([mara, gm].map((client) => watchAs(client, hero.path)));
    await made(hero.send("POST", "/resources/health/bump", { direction: "down" }));
    await made(hero.send("POST", "/actions/check", { audience: "owner_only" }));
    await made(hero.send("POST", "/actions/read_omens", { audience: "campaign" }));
    await note("all_players");
    await note("gm_only");
    await made(other.send("POST", "/resources/health/bump", { direction: "down" }));
    await made(other.send("POST", "/actions/check", { audience: "campaign" }));
    await made(other.send("POST", "/actions/check", { audience: "gm_only" }));
    await settle(streams);

    const heard = streams.map((stream) =>
      changes(stream).map(({ type, characterId: roller }) =>
        roller === undefined || roller === hero.characterId ? type : `${type} of another`,
      ),
    );
    expect(heard).toEqual([
      ["character", "roll", "roll", "decks", "content", "roll of another", "campaign"],
      ["character", "roll", "decks", "content", "content", "roll of another", "roll of another", "campaign"],
    ]);
  });

  it("tells a token for characters only nothing of what the others do", async () => {
    const { gm } = people;
    const token = await issueToken(app, gm.cookie, ["characters:read"]);
    const stream = await watch(hero.path, { authorization: `Bearer ${token}` });
    await note("all_players");
    await settle([stream]);
    expect(changes(stream).map(({ type }) => type)).toEqual(["campaign"]);
  });

  it("follows a character into a campaign and out of it", async () => {
    const { eve } = people;
    const own = await createTestCharacter(eve, versionId);
    const stream = await watchAs(eve, own.path);
    await made(
      table.send(
        "POST",
        `/characters/${own.characterId}/adopt`,
        { acknowledgedDisclosure: true, expectedCharacterRevision: 1 },
        eve,
      ),
    );
    // Only when it says something does it listen to the campaign too. Whoever
    // follows reads the character then, with all that changed until now.
    await vi.waitFor(() => expect(stream.events.length).toBeGreaterThan(1), PATIENCE);
    await settle([stream]);
    expect(stream.ended()).toBe(false);
    expect(changes(stream).some(({ type }) => type === "character")).toBe(true);
  });

  it("does not exist for who may not read it", async () => {
    const stranger = await clientFor(app, "stranger");
    const nobody = "00000000-0000-4000-8000-000000000000";
    for (const path of [table.path, hero.path, `/campaigns/${nobody}`, `/characters/${nobody}`]) {
      const { status, refusal } = await watch(path, { cookie: stranger.cookie });
      expect([path, status, refusal?.error?.code]).toEqual([path, 404, "not_found"]);
    }
    const { status } = await watch(hero.path, { cookie: people.tam.cookie });
    expect(status).toBe(404);
    expect((await watch(table.path, {})).status).toBe(401);
  });

  it("has no head", async () => {
    const answer = await fetch(`${base}${table.path}/events`, {
      method: "HEAD",
      headers: { cookie: people.gm.cookie },
    });
    expect(answer.status).toBe(404);
  });

  it("needs a token that may read, and says nothing of characters to one that may not", async () => {
    const { gm } = people;
    const none = await issueToken(app, gm.cookie, ["systems:read"]);
    expect((await watch(table.path, { authorization: `Bearer ${none}` })).status).toBe(403);

    const token = await issueToken(app, gm.cookie, ["campaigns:read"]);
    const stream = await watch(table.path, { authorization: `Bearer ${token}` });
    await vi.waitFor(() => expect(stream.events).toHaveLength(1));
    await made(hero.send("POST", "/resources/health/bump", { direction: "down" }));
    await made(hero.send("POST", "/actions/read_omens", { audience: "campaign" }));
    await note("gm_only");
    await settle([stream]);

    expect(changes(stream).map(({ type }) => type)).toEqual(["content", "campaign"]);
  });

  it("ends for who is removed, before they hear of anything more", async () => {
    const guest = await clientFor(app, "guest");
    await table.join(guest);
    const stream = await watchAs(guest, table.path);
    const stays = await watchAs(people.eve, table.path);
    await table.remove(guest);
    await note("all_players");

    await vi.waitFor(() => expect(stream.ended()).toBe(true));
    expect(stream.events).toHaveLength(1);
    await settle([stays]);
    expect(stays.ended()).toBe(false);
  });

  it("ends for who has another role, so that they read again as what they are", async () => {
    const guest = await clientFor(app, "guest");
    await table.join(guest);
    const stream = await watchAs(guest, table.path);
    await made(table.send("PATCH", `/members/${guest.userId}`, { role: "co_gm" }));

    await vi.waitFor(() => expect(stream.ended()).toBe(true));
    expect(stream.events).toHaveLength(1);
  });

  it("ends for who no longer plays the character", async () => {
    const { tam } = people;
    const { characterId } = await made(
      table.send<{ characterId: string }>(
        "POST",
        "/characters",
        { name: "Tam's", entityDefinitionId: "character", controllerUserIds: [tam.userId] },
        tam,
      ),
    );
    const theirs = testCharacter(tam, characterId);
    const stream = await watchAs(tam, theirs.path);
    await made(
      table.send("POST", `/characters/${characterId}/assign`, {
        controllerUserIds: [],
        expectedCharacterRevision: 1,
      }),
    );

    await vi.waitFor(() => expect(stream.ended()).toBe(true));
    expect(changes(stream).filter(({ type }) => type !== "campaign")).toEqual([]);
  });

  it("asks the database nothing while nothing changes", async () => {
    const pool = new pg.Pool({ connectionString: db.url });
    const { app: quiet } = await buildTestApi(pool, { hub, streams: { beatMs: 10 } });
    const url = await serve(quiet);
    const streams = [
      await follow(`${url}${table.path}/events`, { cookie: people.gm.cookie }),
      await follow(`${url}${hero.path}/events`, { cookie: people.mara.cookie }),
    ];
    following.push(...streams);
    await vi.waitFor(() => expect(streams.every(({ events }) => events.length === 1)).toBe(true));

    const asked = [vi.spyOn(pool, "query"), vi.spyOn(pool, "connect")];
    const before = streams.map((stream) => stream.beats());
    await vi.waitFor(() => {
      expect(streams.every((stream, index) => stream.beats() >= (before[index] ?? 0) + 10)).toBe(true);
    });

    for (const spy of asked) expect(spy).not.toHaveBeenCalled();
    expect(streams.map(({ events }) => events.length)).toEqual([1, 1]);
    await quiet.close();
    await pool.end();
  });

  it("ends when the person signs out", async () => {
    const guest = await clientFor(app, "guest");
    await table.join(guest);
    const stream = await watchAs(guest, table.path);
    await guest.call("DELETE", "/session");

    await vi.waitFor(() => expect(stream.ended()).toBe(true));
  });

  it("tells who takes an invitation nothing until they are a member", async () => {
    const guest = await clientFor(app, "guest");
    const { token } = await made(
      table.send<{ token: string }>("POST", "/invitations", { intendedRole: "player" }),
    );
    await made(guest.call<InvitationReview>("POST", "/invitations/review", { token }));

    expect((await watch(table.path, { cookie: guest.cookie })).status).toBe(404);
  });
});

describe.skipIf(!hasTestDatabase)("following changes when nothing can be heard", () => {
  it("answers that it does not work now", async () => {
    const db = await createTestDatabase();
    const { app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS });
    try {
      const gm = await clientFor(app, "gm");
      const { versionId } = await publishRules(db.pool, gm);
      const { path } = await openTestTable(gm, versionId);

      const { status } = await gm.call("GET", `${path}/events`);
      expect(status).toBe(503);
    } finally {
      await app.close();
      await db.drop();
    }
  });
});
