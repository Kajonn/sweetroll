import type {
  Campaign,
  CampaignTemplate,
  CharacterMutation,
  CharacterSheet,
  Content,
  InvitationReview,
  Proposal,
} from "@sweetroll/contracts";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../../testing/api.ts";
import { openTestTable, type TestTable } from "../../testing/campaigns.ts";
import { createTestCharacter, type Failure, publishRules } from "../../testing/characters.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";

// Commands that arrive at the same time, and commands that are sent again.

describe.skipIf(!hasTestDatabase)("commands in a campaign that meet", () => {
  let db: TestDatabase;
  let app: FastifyInstance;
  let versionId: string;
  let gm: TestClient;
  let mara: TestClient;
  let tam: TestClient;
  let table: TestTable;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS }));
    [gm, mara, tam] = (await Promise.all(["gm", "mara", "tam"].map((name) => clientFor(app, name)))) as [
      TestClient,
      TestClient,
      TestClient,
    ];
    ({ versionId } = await publishRules(db.pool, gm, derivedTemplateDocument()));
  });
  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });
  beforeEach(async () => {
    table = await openTestTable(gm, versionId);
  });

  const statuses = (replies: readonly { status: number }[]) => replies.map(({ status }) => status).sort();
  const revision = async () => (await table.get<Campaign>()).revision;

  it("lets one person in by an invitation, however many answer it at once", async () => {
    const { body: invitation } = await table.send<{ token: string }>("POST", "/invitations", {
      intendedRole: "player",
    });
    const { token } = invitation;
    const { body: review } = await mara.call<InvitationReview>("POST", "/invitations/review", { token });
    const answer = {
      campaignId: table.campaignId,
      token,
      expectedInvitationRevision: review.invitationRevision,
      reviewedAccessRevision: review.accessRevision,
    };
    const people = [mara, tam, mara, tam];
    const replies = await Promise.all(
      people.map((client) => client.call("POST", "/invitations/accept", { ...answer, ...key() })),
    );
    expect(replies.filter(({ status }) => status === 200)).toHaveLength(1);
    const { members } = await table.get<{ members: { userId: string }[] }>("/members");
    expect(members).toHaveLength(2);
  });

  it("takes one of two changes at the same revision", async () => {
    const expectedCampaignRevision = await revision();
    const replies = await Promise.all(
      ["Reed Keep", "Salt Keep", "Ash Keep"].map((title) =>
        table.send("PATCH", "", { title, expectedCampaignRevision }),
      ),
    );
    expect(statuses(replies)).toEqual([200, 409, 409]);
    expect(await revision()).toBe(expectedCampaignRevision + 1);
  });

  it("answers a command that is sent again as before, but only to a member", async () => {
    await table.join(mara);
    const note = { title: "Dear diary", audience: "owner_only", ...key() };
    const write = () => mara.call<Content & Failure>("POST", `${table.path}/content`, note);
    const written = await write();
    expect(written.status).toBe(201);
    expect((await write()).body).toEqual(written.body);
    const other = await mara.call<Failure>("POST", `${table.path}/content`, { ...note, title: "Dear gull" });
    expect(other).toMatchObject({ status: 409, body: { error: { code: "idempotency_mismatch" } } });
    await table.remove(mara);
    expect((await write()).status).toBe(404);
  });

  it("lets nobody roll for a character that leaves", async () => {
    await table.join(mara);
    const hero = await createTestCharacter(mara, versionId);
    const adopted = await table.send<CharacterSheet>(
      "POST",
      `/characters/${hero.characterId}/adopt`,
      { expectedCharacterRevision: 1, acknowledgedDisclosure: true },
      mara,
    );
    expect(adopted.status).toBe(200);
    const roll = { audience: "campaign", expectedRevision: adopted.body.revision };
    const [removed, ...rolls] = await Promise.all([
      table.send("DELETE", `/members/${mara.userId}`),
      ...[1, 2, 3].map(() => hero.send("POST", "/actions/check", roll)),
    ]);
    expect(removed.status).toBe(200);
    // Each came before the character went home, or was told that it is somewhere else now.
    for (const { status } of rolls) expect([200, 400, 409]).toContain(status);
    const { rows } = await db.pool.query<{ count: number }>(
      "SELECT count(*)::integer AS count FROM rolls WHERE campaign_id = $1",
      [table.campaignId],
    );
    expect(rows[0]?.count).toBe(rolls.filter(({ status }) => status === 200).length);
    expect(await hero.sheet()).toMatchObject({ campaign: null, ownerId: mara.userId });
    expect(
      (await hero.send<CharacterMutation>("POST", "/actions/check", { audience: "campaign" })).status,
    ).toBe(400);
  });

  it("decides a suggestion once", async () => {
    await table.join(mara);
    const proposals = `${table.path}/item-proposals`;
    const suggestion = { kind: "item", content: { name: "Eel cloak" }, ...key() };
    const { body: proposal } = await mara.call<Proposal>("POST", proposals, suggestion);
    const decide = (verdict: string) =>
      gm.call("POST", `${proposals}/${proposal.proposalId}/${verdict}`, {
        expectedProposalRevision: 1,
        ...key(),
      });
    const replies = await Promise.all([decide("approve"), decide("reject"), decide("approve")]);
    expect(statuses(replies)).toEqual([200, 409, 409]);
    const { templates } = await table.get<{ templates: CampaignTemplate[] }>("/item-templates");
    const { status } = await table.get<Proposal>(`/item-proposals/${proposal.proposalId}`);
    expect(templates).toHaveLength(status === "approved" ? 1 : 0);
  });

  it("puts a template on a sheet at the revision that the player saw", async () => {
    await table.join(mara);
    const items = `${table.path}/item-templates`;
    const { body: lantern } = await gm.call<CampaignTemplate>("POST", items, {
      kind: "item",
      content: { name: "Hooded lantern" },
      ...key(),
    });
    const { templateId } = lantern;
    const hero = await createTestCharacter(mara, versionId);
    const { body: adopted } = await table.send<CharacterSheet>(
      "POST",
      `/characters/${hero.characterId}/adopt`,
      { expectedCharacterRevision: 1, acknowledgedDisclosure: true },
      mara,
    );
    const source = {
      kind: "campaign",
      campaignId: table.campaignId,
      templateId,
      templateRevision: 1,
      contentRevision: 1,
    };
    const [placed, changed] = await Promise.all([
      hero.send("POST", "/entries", {
        entryId: "7c487d32-bfc6-4148-ba15-77cf10ff0230",
        slotId: "inventory",
        templateId: null,
        source,
        expectedRevision: adopted.revision,
      }),
      gm.call("PATCH", `${items}/${templateId}`, {
        content: { name: "Broken lantern" },
        expectedTemplateRevision: 1,
        ...key(),
      }),
    ]);
    expect(changed.status).toBe(200);
    expect([200, 201, 409]).toContain(placed.status);
    const { entries } = await hero.sheet();
    expect(entries.map(({ values }) => values.name)).toEqual(placed.status === 409 ? [] : ["Hooded lantern"]);
  });
});
