import type {
  CampaignActivity,
  CampaignExport,
  CampaignTemplate,
  CampaignTemplatePage,
  CharacterActivity,
  CharacterLibrary,
  CharacterPlay,
  Content,
  ContentPage,
  ContentPreview,
  PlayedActivity,
  Roll,
} from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { publishRules, type TestCharacter, testCharacter } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";

// Who sees a note, a roll and a template, on every way to them. The writer of
// each is the player Mara; Tam is the player who is named, and Eve is neither.

const READERS = ["gm", "co", "mara", "tam", "eve", "gone", "stranger"] as const;
type Reader = (typeof READERS)[number];

/** For each audience, who sees it: the letters of the readers in the order above. */
type Seen = Record<string, readonly Reader[]>;
const GMS: readonly Reader[] = ["gm", "co"];
const PLAYERS: readonly Reader[] = ["mara", "tam", "eve"];
const NOTES: Seen = {
  all_players: [...GMS, ...PLAYERS],
  selected_players: [...GMS, "tam"],
  gm_only: GMS,
  owner_only: ["mara"],
};
const ROLLS: Seen = {
  campaign: [...GMS, ...PLAYERS],
  gm_only: [...GMS, "mara"],
  owner_only: ["mara"],
};
const TEMPLATES: Seen = {
  all_players: [...GMS, ...PLAYERS],
  selected_players: [...GMS, "tam"],
  gm_only: GMS,
};

describe.skipIf(!hasTestDatabase)("what each member sees", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let people: Record<Reader, TestClient>;
  let table: TestTable;
  let hero: TestCharacter;
  const notes: Record<string, string> = {};
  const rolls: Record<string, string> = {};
  const templates: Record<string, string> = {};

  async function made<T>(answer: Promise<{ status: number; body: T }>): Promise<T> {
    const { status, body } = await answer;
    if (status >= 300) throw new Error(`answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    const clients = await Promise.all(READERS.map((name) => clientFor(app, name)));
    people = Object.fromEntries(READERS.map((name, index) => [name, clients[index]])) as typeof people;
    const { gm, co, mara, tam, eve, gone } = people;
    const { versionId } = await publishRules(db.pool, gm);
    table = await openTestTable(gm, versionId);
    await table.join(co, "co_gm");
    for (const player of [mara, tam, eve, gone]) await table.join(player);

    // The GM writes what a player may not: a note that others read.
    for (const audience of Object.keys(NOTES)) {
      const writer = audience === "owner_only" ? mara : gm;
      const { contentId } = await made(
        writer.call<Content>("POST", `${table.path}/content`, {
          title: audience,
          audience,
          ...(audience === "selected_players" && { grantedUserIds: [tam.userId, gone.userId] }),
          ...key(),
        }),
      );
      notes[audience] = contentId;
    }
    const { characterId } = await made(
      table.send<{ characterId: string }>(
        "POST",
        "/characters",
        { name: "Mara's", entityDefinitionId: "character", controllerUserIds: [mara.userId] },
        mara,
      ),
    );
    hero = testCharacter(mara, characterId);
    for (const audience of Object.keys(ROLLS)) {
      const { roll } = await made(hero.send<{ roll: Roll }>("POST", "/actions/check", { audience }));
      rolls[audience] = roll.rollId;
    }
    for (const audience of Object.keys(TEMPLATES)) {
      const grants = [tam, gone].map(({ userId }) => ({ userId, generation: 1 }));
      const { templateId } = await made(
        gm.call<CampaignTemplate>("POST", `${table.path}/item-templates`, {
          kind: "item",
          audience,
          content: { name: audience },
          ...(audience === "selected_players" && { grants }),
          ...key(),
        }),
      );
      templates[audience] = templateId;
    }
    await table.remove(gone);
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  /** Asks each reader, and says who got through. */
  async function whoSees(ask: (client: TestClient) => Promise<boolean>): Promise<Reader[]> {
    const answers = await Promise.all(READERS.map((name) => ask(people[name])));
    return READERS.filter((_name, index) => answers[index]);
  }
  const reads = (path: string) => async (client: TestClient) => {
    const { status } = await client.call("GET", path);
    expect([200, 404]).toContain(status);
    return status === 200;
  };
  const activityOf = async (client: TestClient) =>
    (await client.call<CampaignActivity>("GET", `${table.path}/activity?limit=100`)).body?.events ?? [];

  it("a character in the library of whoever plays it, and not of the GMs", async () => {
    const library = async (client: TestClient) =>
      (await client.call<CharacterLibrary>("GET", "/characters/library")).body.characters;
    expect(await whoSees(async (client) => (await library(client)).length > 0)).toEqual(["mara"]);
    expect(await library(people.mara)).toMatchObject([
      {
        name: "Mara's",
        campaign: { campaignId: table.campaignId, title: "River Keep" },
        playable: true,
        rights: { manage: false, own: false },
      },
    ]);
  });

  it("the sheet of a character, with what its reader may do", async () => {
    expect(await whoSees(reads(`${hero.path}/play`))).toEqual(["gm", "co", "mara"]);
    const readBy = (client: TestClient) =>
      testCharacter(client, hero.characterId).get<CharacterPlay>("/play");
    const shown = { campaignName: "River Keep", playable: true };
    expect(await readBy(people.mara)).toMatchObject({ ...shown, rights: { manage: false, own: false } });
    expect(await readBy(people.gm)).toMatchObject({ ...shown, rights: { manage: true, own: false } });
  });

  it.each(Object.keys(NOTES))("a note for %s", async (audience) => {
    const contentId = notes[audience];
    const readers = NOTES[audience];
    expect(await whoSees(reads(`/content/${contentId}`))).toEqual(readers);
    const listed = await whoSees(async (client) => {
      const { body } = await client.call<ContentPage>("GET", `${table.path}/content`);
      return body.content?.some((note) => note.contentId === contentId) ?? false;
    });
    expect(listed).toEqual(readers);
    const heard = await whoSees(async (client) =>
      (await activityOf(client)).some(({ sourceContentId }) => sourceContentId === contentId),
    );
    expect(heard).toEqual(readers);
  });

  it.each(Object.keys(ROLLS))("a roll for %s", async (audience) => {
    const rollId = rolls[audience];
    const heard = await whoSees(async (client) =>
      (await activityOf(client)).some(({ sourceRollId }) => sourceRollId === rollId),
    );
    expect(heard).toEqual(ROLLS[audience]);
    // The sheet is only for the GMs and who plays the character.
    const onSheet = ROLLS[audience]?.filter((name) => name !== "tam" && name !== "eve");
    expect(await whoSees(reads(`${hero.path}/rolls/${rollId}`))).toEqual(onSheet);
    const inHistory = await whoSees(async (client) => {
      const { body } = await client.call<CharacterActivity>("GET", `${hero.path}/activity`);
      return body.events?.some(({ roll }) => roll?.rollId === rollId) ?? false;
    });
    expect(inHistory).toEqual(onSheet);
    // The list of everything that one plays has it for whoever plays the character.
    const inPlayed = await whoSees(async (client) => {
      const { body } = await client.call<PlayedActivity>("GET", "/characters/activity?limit=100");
      return body.events.some(({ roll }) => roll?.rollId === rollId);
    });
    expect(inPlayed).toEqual(["mara"]);
  });

  it.each(Object.keys(TEMPLATES))("a template for %s", async (audience) => {
    const templateId = templates[audience];
    const readers = TEMPLATES[audience];
    expect(await whoSees(reads(`${table.path}/item-templates/${templateId}`))).toEqual(readers);
    expect(await whoSees(reads(`${table.path}/item-templates/${templateId}/image`))).toEqual(readers);
    const listed = await whoSees(async (client) => {
      const { body } = await client.call<CampaignTemplatePage>("GET", `${table.path}/item-templates`);
      return body.templates?.some((template) => template.templateId === templateId) ?? false;
    });
    expect(listed).toEqual(readers);
  });

  it("exports to a GM what that GM sees", async () => {
    for (const name of GMS) {
      const { body } = await people[name].call<CampaignExport>("POST", `${table.path}/exports`, key());
      const seenBy = (all: Seen) => Object.keys(all).filter((audience) => all[audience]?.includes(name));
      expect(body.content.map((note) => (note as Content).title).sort()).toEqual(seenBy(NOTES).sort());
      expect(body.rolls.map(({ audience }) => audience).sort()).toEqual(seenBy(ROLLS).sort());
      expect(body.templates).toHaveLength(3);
    }
  });

  it("previews to a GM what a player sees, except what is only that player's", async () => {
    const previewOf = async <T>(kind: string, name: Reader) =>
      made(people.co.call<T>("POST", `${table.path}/${kind}`, { targetUserId: people[name].userId }));
    for (const name of PLAYERS) {
      const seenBy = (all: Seen) =>
        Object.keys(all)
          .filter((audience) => audience !== "owner_only" && all[audience]?.includes(name))
          .sort();
      const { content } = await previewOf<ContentPreview>("content-preview", name);
      expect(
        [content]
          .flat()
          .map(({ title }) => title)
          .sort(),
      ).toEqual(seenBy(NOTES));
      const page = await previewOf<CampaignTemplatePage>("item-template-preview", name);
      expect(page.templates.map((template) => template.content.name).sort()).toEqual(seenBy(TEMPLATES));
    }
  });

  it("does not show again what someone was named for before they left", async () => {
    await table.join(people.gone);
    expect(await reads(`/content/${notes.all_players}`)(people.gone)).toBe(true);
    expect(await reads(`/content/${notes.selected_players}`)(people.gone)).toBe(false);
    expect(await reads(`${table.path}/item-templates/${templates.selected_players}`)(people.gone)).toBe(
      false,
    );
    await table.remove(people.gone);
  });

  it("a roll that a GM keeps from the player of the character", async () => {
    const theirs = testCharacter(people.gm, hero.characterId);
    const { roll } = await made(
      theirs.send<{ roll: Roll }>("POST", "/actions/check", { audience: "gm_only" }),
    );
    const { body } = await people.mara.call<PlayedActivity>("GET", "/characters/activity?limit=100");
    expect(body.events.length).toBeGreaterThan(3);
    expect(body.events.map(({ rollId }) => rollId)).not.toContain(roll.rollId);
    expect(new Set(body.events.map(({ character }) => character.name))).toEqual(new Set(["Mara's"]));
  });
});
