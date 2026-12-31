import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { type Campaign, openTable, type Sheet, tableScopes } from "./campaign.ts";
import type { Revision } from "./publish.ts";
import { scenario } from "./runner.ts";

/** A campaign as a whole through public API v1: opening, changing and closing it, its activity and its export. */
const missing = "00000000-0000-4000-8000-000000000001";

scenario("campaigns: open, change, archive and recover", async ({ actor, phase, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const player = await actor("bob", tableScopes);
  const stranger = await actor("cara", tableScopes);

  await phase("Open");
  const request = {
    title: "River Keep",
    systemVersionId: versionId,
    description: "A keep on a river.",
    idempotencyKey: randomUUID(),
  };
  const opened = await gm.json<Campaign>("POST /campaigns", request, 201);
  expect(opened).toMatchObject({
    ownerId: gm.actorId,
    systemVersionId: versionId,
    title: "River Keep",
    description: "A keep on a river.",
    status: "active",
    revision: 1,
    archivedAt: null,
  });
  expect(await gm.json("POST /campaigns", request, 201)).toEqual(opened);
  await gm.status("POST /campaigns", 409, { ...request, title: "Another keep" });
  await gm.status("POST /campaigns", 404, {
    title: "No rules",
    systemVersionId: missing,
    idempotencyKey: randomUUID(),
  });
  await gm.status("POST /campaigns", 400, {
    title: "  ",
    systemVersionId: versionId,
    idempotencyKey: randomUUID(),
  });
  const path = `/campaigns/${opened.campaignId}` as const;
  expect(await gm.json(`GET ${path}`)).toMatchObject(opened);
  await stranger.status(`GET ${path}`, 404);
  await gm.status(`GET /campaigns/${missing}`, 404);

  await phase("List in pages");
  for (const title of ["Salt Coast", "Ash Road"])
    await gm.command("POST /campaigns", { title, systemVersionId: versionId }, 201);
  type Page = {
    campaigns: Array<{ campaignId: string; title: string; status: string; revision: number }>;
    nextCursor: string | null;
  };
  const first = await gm.json<Page>("GET /campaigns?limit=2");
  expect(first.campaigns.map(({ title }) => title)).toEqual(["Ash Road", "Salt Coast"]);
  const second = await gm.json<Page>(`GET /campaigns?limit=2&cursor=${first.nextCursor}`);
  expect(second).toMatchObject({
    campaigns: [{ campaignId: opened.campaignId, title: "River Keep", status: "active" }],
    nextCursor: null,
  });
  expect(await stranger.json("GET /campaigns")).toEqual({ campaigns: [], nextCursor: null });

  await phase("Change title and description");
  const table = await openTable(gm, versionId, "The Drowned Abbey");
  await table.join(player);
  const before = await table.read();
  const renamed = await gm.command<Campaign>(`PATCH ${table.path}`, {
    title: "The Sunken Abbey",
    expectedCampaignRevision: before.revision,
  });
  // Members' access does not change with the title.
  expect(renamed).toMatchObject({
    title: "The Sunken Abbey",
    description: "",
    revision: before.revision + 1,
    accessRevision: before.accessRevision,
  });
  const described = await gm.command<Campaign>(`PATCH ${table.path}`, {
    description: "Bring a boat.",
    expectedCampaignRevision: renamed.revision,
  });
  expect(await player.json(`GET ${table.path}`)).toMatchObject({
    title: "The Sunken Abbey",
    description: "Bring a boat.",
  });
  const stale = await gm.refused(`PATCH ${table.path}`, 409, {
    title: "Late",
    expectedCampaignRevision: before.revision,
    idempotencyKey: randomUUID(),
  });
  expect(stale).toMatchObject({ latestRevision: described.revision });
  await gm.status(`PATCH ${table.path}`, 400, {
    expectedCampaignRevision: described.revision,
    idempotencyKey: randomUUID(),
  });
  await player.status(`PATCH ${table.path}`, 403, {
    title: "Mine",
    expectedCampaignRevision: described.revision,
    idempotencyKey: randomUUID(),
  });
  await stranger.status(`PATCH ${table.path}`, 404, {
    title: "Mine",
    expectedCampaignRevision: described.revision,
    idempotencyKey: randomUUID(),
  });

  await phase("Archive");
  const hero = await table.create("Mara", [player.actorId]);
  const { revision } = await table.read();
  await player.status(`POST ${table.path}/archive`, 403, {
    expectedCampaignRevision: revision,
    idempotencyKey: randomUUID(),
  });
  const archived = await gm.command<Campaign>(`POST ${table.path}/archive`, {
    expectedCampaignRevision: revision,
  });
  expect(archived).toMatchObject({
    status: "archived",
    revision: revision + 1,
    archivedAt: expect.any(String),
  });
  await gm.status(`POST ${table.path}/archive`, 409, {
    expectedCampaignRevision: archived.revision,
    idempotencyKey: randomUUID(),
  });
  const shut = { expectedCampaignRevision: archived.revision, idempotencyKey: randomUUID() };
  await gm.status(`PATCH ${table.path}`, 409, { title: "Closed", ...shut });
  await gm.status(`POST ${table.path}/invitations`, 409, { intendedRole: "player", ...shut });
  await gm.status(`POST ${table.path}/characters`, 409, {
    name: "Late",
    entityDefinitionId: "character",
    ...shut,
  });
  await gm.status(`POST ${table.path}/content`, 409, { title: "Late", idempotencyKey: randomUUID() });
  await player.status(`PATCH /characters/${hero.characterId}`, 409, {
    command: "rename",
    name: "Late",
    expectedRevision: hero.revision,
    idempotencyKey: randomUUID(),
  });
  await player.status(`POST /characters/${hero.characterId}/actions/check`, 409, {
    expectedRevision: hero.revision,
    idempotencyKey: randomUUID(),
  });
  // Reading goes on.
  expect(await player.json(`GET ${table.path}`)).toMatchObject({ status: "archived" });
  expect(await player.json(`GET /characters/${hero.characterId}`)).toMatchObject({ name: "Mara" });

  await phase("Recover");
  const back = await gm.command<Campaign>(`POST ${table.path}/recover`, {
    expectedCampaignRevision: archived.revision,
  });
  expect(back).toMatchObject({ status: "active", revision: archived.revision + 1, archivedAt: null });
  await gm.status(`POST ${table.path}/recover`, 409, {
    expectedCampaignRevision: back.revision,
    idempotencyKey: randomUUID(),
  });
  await player.command(`PATCH /characters/${hero.characterId}`, {
    command: "rename",
    name: "Mara Flint",
    expectedRevision: hero.revision,
  });
});

scenario(
  "campaigns: activity and export follow what a person may see",
  async ({ actor, phase, versionId }) => {
    const gm = await actor("ada", tableScopes);
    const mara = await actor("bob", tableScopes);
    const tam = await actor("cara", tableScopes);
    const stranger = await actor("dan", tableScopes);
    const table = await openTable(gm, versionId, "Ash Road");
    await table.join(mara);
    await table.join(tam);
    const hero = await table.create("Mara", [mara.actorId]);
    type Rolled = Revision & { roll: { audience: string; total: number } };
    const roll = (audience: string) =>
      mara.command<Rolled>(`POST /characters/${hero.characterId}/actions/check`, {
        audience,
        expectedRevision: hero.revision,
      });

    await phase("Roll with three audiences and write two notes");
    for (const audience of ["campaign", "gm_only", "owner_only"])
      expect((await roll(audience)).roll.audience).toBe(audience);
    const open = await gm.command<{ contentId: string }>(
      `POST ${table.path}/content`,
      { title: "The gate", audience: "all_players" },
      201,
    );
    const secret = await gm.command<{ contentId: string }>(
      `POST ${table.path}/content`,
      { title: "The traitor", audience: "gm_only" },
      201,
    );

    await phase("Each person reads their own feed");
    type Feed = {
      events: Array<{
        eventId: string;
        kind: string;
        actorId: string;
        sourceContentId: string | null;
        sourceRollId: string | null;
      }>;
      nextCursor: string | null;
    };
    const feed = async (who: typeof gm) =>
      (await who.json<Feed>(`GET ${table.path}/activity?limit=100`)).events;
    const seen = async (who: typeof gm) => {
      const events = await feed(who);
      return {
        rolls: events.filter(({ kind }) => kind === "roll_executed").length,
        notes: events.flatMap(({ sourceContentId }) => sourceContentId ?? []).sort(),
      };
    };
    expect(await seen(gm)).toEqual({ rolls: 2, notes: [open.contentId, secret.contentId].sort() });
    expect(await seen(mara)).toEqual({ rolls: 3, notes: [open.contentId] });
    expect(await seen(tam)).toEqual({ rolls: 1, notes: [open.contentId] });
    await stranger.status(`GET ${table.path}/activity`, 404);

    await phase("Read the feed in pages");
    const whole = await feed(mara);
    const pages: string[] = [];
    for (let cursor: string | null = ""; cursor !== null; ) {
      const page: Feed = await mara.json<Feed>(
        `GET ${table.path}/activity?limit=2${cursor && `&cursor=${cursor}`}`,
      );
      expect(page.events.length).toBeLessThanOrEqual(2);
      pages.push(...page.events.map(({ eventId }) => eventId));
      cursor = page.nextCursor;
    }
    expect(pages).toEqual(whole.map(({ eventId }) => eventId));

    await phase("Export as a GM");
    type Export = {
      exportVersion: number;
      campaign: { title: string };
      members: Array<{ userId: string; role: string }>;
      content: Array<{ contentId: string; title: string }>;
      activity: unknown[];
      rolls: Array<{ characterId: string; audience: string }>;
      templates: unknown[];
      proposals: unknown[];
    };
    const exported = await gm.command<Export>(`POST ${table.path}/exports`, {});
    expect(exported).toMatchObject({
      exportVersion: 1,
      campaign: { title: "Ash Road" },
      templates: [],
      proposals: [],
    });
    expect(exported.members.map(({ role }) => role).sort()).toEqual(["owner", "player", "player"]);
    expect(exported.content.map(({ title }) => title).sort()).toEqual(["The gate", "The traitor"]);
    // Not even the GM's export holds a roll that a player keeps to themselves.
    expect(exported.rolls.map(({ audience }) => audience).sort()).toEqual(["campaign", "gm_only"]);
    await mara.status(`POST ${table.path}/exports`, 403, { idempotencyKey: randomUUID() });
    await stranger.status(`POST ${table.path}/exports`, 404, { idempotencyKey: randomUUID() });

    await phase("The sheet's own history holds what happened to it");
    type History = { events: Array<{ kind: string; rollId: string | null; roll?: { audience: string } }> };
    const history = async (who: typeof gm) =>
      (await who.json<History>(`GET /characters/${hero.characterId}/activity`)).events;
    const audiences = async (who: typeof gm) =>
      (await history(who)).flatMap(({ roll: made }) => made?.audience ?? []).sort();
    expect(await audiences(mara)).toEqual(["campaign", "gm_only", "owner_only"]);
    expect(await audiences(gm)).toEqual(["campaign", "gm_only"]);
    await tam.status(`GET /characters/${hero.characterId}/activity`, 404);
    await gm.json<Sheet>(`GET /characters/${hero.characterId}`);
  },
);
