import type {
  CampaignActivity,
  CampaignCharacterPage,
  CampaignCreationOptions,
  CampaignOverview,
  CampaignPage,
  CampaignSession,
  CharacterCommandResult,
  CharacterPlay,
  CharacterSheet,
  CreationOptions,
  InvitationReview,
} from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { publishRules } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";

describe.skipIf(!hasTestDatabase)("what the screens of a campaign read", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let gm: TestClient;
  let mara: TestClient;
  let table: TestTable;
  let hero: CharacterSheet;
  let hound: CharacterSheet;
  let hedda: CharacterSheet;

  const make = async (name: string, more: object = {}, client = gm) => {
    const body = { name, entityDefinitionId: "character", ...more };
    return (await table.send<CharacterSheet>("POST", "/characters", body, client)).body;
  };
  const note = (title: string, audience: string, client = gm) =>
    client.call("POST", `${table.path}/content`, { title, audience, ...key() });
  const act = async (client: TestClient, { characterId, revision }: CharacterSheet, more: object = {}) => {
    const body = { expectedRevision: revision, ...more, ...key() };
    const answer = await client.call<CharacterCommandResult>(
      "POST",
      `/characters/${characterId}/actions/check`,
      body,
    );
    expect(answer.status).toBe(200);
    return answer.body;
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    [gm, mara] = await Promise.all([clientFor(app, "gm"), clientFor(app, "mara")]);
    const names = "UPDATE users SET display_name = CASE WHEN id = $1 THEN 'Sanna' ELSE 'Mara' END";
    await db.pool.query(names, [gm.userId]);
    const { versionId } = await publishRules(db.pool, gm);
    table = await openTestTable(gm, versionId);
    await table.join(mara);
    hero = await make("Rowan", {}, mara);
    hound = await make("Marsh hound");
    hedda = await make("Old Hedda");
    const offer = { controllerUserIds: [], designateClaimants: [mara.userId], expectedCharacterRevision: 1 };
    await table.send("POST", `/characters/${hedda.characterId}/assign`, offer);
    await note("The bridge", "gm_only");
    await note("House rules", "all_players");
    await note("My debts", "owner_only", mara);
    await table.send("POST", "/invitations", { intendedRole: "player" });
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it("names everyone and counts what there is, for who asks", async () => {
    const forGm = await table.get<CampaignOverview>("/overview");
    expect(forGm).toMatchObject({
      campaign: { title: "River Keep", ownerId: gm.userId },
      you: { userId: gm.userId, role: "owner", generation: 1 },
      offered: [],
      people: [
        { userId: gm.userId, name: "Sanna", role: "owner" },
        { userId: mara.userId, name: "Mara", role: "player" },
      ],
      prepared: {
        characters: 3,
        played: 1,
        notes: 2,
        sharedNotes: 1,
        scenes: 0,
        shownSceneId: null,
        latestSceneId: null,
        displays: 0,
        invitations: 1,
      },
    });
    expect(Date.parse(forGm.prepared?.invitationsUntil ?? "")).toBeGreaterThan(Date.now());
    expect(forGm.rules.semanticVersion).toBe("1.0.0");

    const forMara = await table.get<CampaignOverview>("/overview", mara);
    expect(forMara).toMatchObject({ you: { role: "player" }, prepared: null });
    expect(forMara.offered).toEqual([
      expect.objectContaining({ characterId: hedda.characterId, name: "Old Hedda" }),
    ]);
  });

  it("tells every player of a campaign item that all see, and of none that waits for others", async () => {
    const lantern = { kind: "item", content: { name: "Hooded lantern" } };
    const add = (audience: string) =>
      gm.call("POST", `${table.path}/item-templates`, { ...lantern, audience, ...key() });
    await add("all_players");
    await add("gm_only");
    await mara.call("POST", `${table.path}/item-proposals`, { ...lantern, ...key() });
    const [forGm, forMara] = await Promise.all([
      table.get<CampaignOverview>("/overview"),
      table.get<CampaignOverview>("/overview", mara),
    ]);
    expect(forGm).toMatchObject({ items: 2, proposals: 1 });
    expect(forMara).toMatchObject({ items: 1, proposals: 1 });
  });

  it("gives the characters as their sheets show them", async () => {
    const { characters, decks } = await table.get<CampaignSession>("/session");
    expect(characters.map(({ character }) => character.name)).toEqual(["Rowan", "Marsh hound", "Old Hedda"]);
    const sheet = await gm.call<CharacterPlay>("GET", `/characters/${hero.characterId}/play`);
    const { rules: _, campaignName: __, decks: ofSheet, applicableRolls: ___, ...own } = sheet.body;
    expect(characters[0]).toEqual(own);
    expect(decks).toEqual(ofSheet);

    const first = await table.get<CampaignSession>("/session?limit=2");
    const rest = await table.get<CampaignSession>(`/session?limit=2&cursor=${first.nextCursor}`);
    expect(first.characters).toHaveLength(2);
    expect(rest).toMatchObject({ nextCursor: null, characters: [{ character: { name: "Old Hedda" } }] });
  });

  it("gives a player only the characters that they play, and nobody an archived one", async () => {
    const forMara = await table.get<CampaignSession>("/session", mara);
    expect(forMara.characters.map(({ character }) => character.name)).toEqual(["Rowan"]);
    const extra = await make("Miller");
    const archive = { command: "archive", expectedRevision: extra.revision, ...key() };
    expect((await gm.call("PATCH", `/characters/${extra.characterId}`, archive)).status).toBe(200);
    const { characters } = await table.get<CampaignSession>("/session");
    expect(characters.map(({ character }) => character.name)).not.toContain("Miller");
  });

  it("tells who plays a character, and only GMs to whom one is offered", async () => {
    const { characters } = await table.get<CampaignCharacterPage>("/characters");
    const of = (characterId: string) => characters.find((one) => one.characterId === characterId);
    const { userId } = mara;
    const nobody = { broughtBy: null, portraitFileId: null };
    expect(of(hero.characterId)).toMatchObject({ controllers: [userId], offeredTo: [], ...nobody });
    expect(of(hedda.characterId)).toMatchObject({ controllers: [], offeredTo: [userId], ...nobody });

    // Whoever plays it already does not wait for it any more.
    const offer = { controllerUserIds: [], designateClaimants: [userId], expectedCharacterRevision: 1 };
    const { characterId } = await make("Two-face");
    await table.send("POST", `/characters/${characterId}/assign`, offer);
    const revision = { expectedCharacterRevision: 1 };
    const path = `/characters/${characterId}/assign`;
    await table.send("POST", path, { controllerUserIds: [userId], ...revision });
    const later = await table.get<CampaignCharacterPage>("/characters");
    expect(later.characters[0]).toMatchObject({ name: "Two-face", controllers: [userId], offeredTo: [] });
    await table.send("POST", path, { controllerUserIds: [], ...revision });
    const forMara = await table.get<CampaignCharacterPage>("/characters", mara);
    expect(forMara.characters).toMatchObject([{ name: "Rowan", offeredTo: [] }]);
  });

  it("tells players what a character can be, also by rules that they may not use elsewhere", async () => {
    const elsewhere = `/characters/creation-options?systemVersionId=${hero.systemVersionId}`;
    const { body } = await gm.call<CreationOptions>("GET", elsewhere);
    const sharing = { access: "private" };
    expect((await gm.call("PUT", `/systems/${body.systemId}/sharing`, sharing)).status).toBe(200);
    expect((await mara.call("GET", elsewhere)).status).toBe(404);
    const forMara = await table.get<CampaignCreationOptions>("/creation-options", mara);
    expect(forMara.entities.length).toBeGreaterThan(0);
    expect(forMara.entities).toEqual(
      body.entities.map(({ id, label, kind, presets }) => ({ id, label, kind, ...(presets && { presets }) })),
    );
  });

  it("says who rolled what, by the names on the sheet at that time", async () => {
    await act(gm, hound, { audience: "gm_only" });
    const { roll } = await act(mara, hero);
    await gm.call("PATCH", `/characters/${hero.characterId}`, {
      command: "rename",
      name: "Rowan the Late",
      expectedRevision: hero.revision,
      ...key(),
    });
    const { events } = await table.get<CampaignActivity>("/activity");
    const rolls = events.filter(({ sourceRollId }) => sourceRollId !== null);
    expect(rolls).toMatchObject([
      {
        actorName: "Mara",
        character: { name: "Rowan the Late" },
        action: { name: "Check", item: null },
        roll,
      },
      { actorName: "Sanna", character: { name: "Marsh hound" }, roll: { audience: "gm_only" } },
    ]);
    expect(events).toContainEqual(expect.objectContaining({ noteTitle: "House rules", action: null }));

    const forMara = await table.get<CampaignActivity>("/activity", mara);
    expect(JSON.stringify(forMara)).not.toContain("Marsh hound");
    expect(JSON.stringify(forMara)).not.toContain("The bridge");
  });

  it("lists the campaigns of a person with what they are in each", async () => {
    const listed = async (client: TestClient) =>
      (await client.call<CampaignPage>("GET", "/campaigns")).body.campaigns;
    expect(await listed(gm)).toMatchObject([{ role: "owner", ownerName: "Sanna", characters: [] }]);
    expect(await listed(mara)).toMatchObject([
      { role: "player", ownerName: "Sanna", characters: ["Rowan the Late"], title: "River Keep" },
    ]);
  });

  it("names the rules to someone who is invited", async () => {
    const { body } = await table.send<{ token: string }>("POST", "/invitations", { intendedRole: "player" });
    const { token } = body;
    const review = await mara.call<InvitationReview>("POST", "/invitations/review", { token });
    const { rules } = await table.get<CampaignOverview>("/overview");
    expect(review.body.systemName).toBe(rules.systemName);
  });
});
