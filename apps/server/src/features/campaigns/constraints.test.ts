import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { insertCampaign, insertMember } from "../../testing/campaigns.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../../testing/database.ts";
import { compiledPackage, insertSystem, insertVersion } from "../../testing/systems.ts";

// What the database keeps true of a campaign, whatever the code does.

describe.skipIf(!hasTestDatabase)("campaign tables", () => {
  let db: TestDatabase;
  let ada: string;
  let bob: string;
  let systemId: string;
  let versionId: string;
  let campaignId: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    const person = async () => {
      const { rows } = await db.pool.query<{ id: string }>("INSERT INTO users DEFAULT VALUES RETURNING id");
      return rows[0]?.id ?? "";
    };
    [ada, bob] = [await person(), await person()];
    systemId = await insertSystem(db.pool, { ownerId: ada });
    versionId = await insertVersion(db.pool, systemId, compiledPackage(systemId));
    campaignId = await insertCampaign(db.pool, { ownerId: ada, versionId });
  });
  afterAll(() => db?.drop());

  /** The name of the constraint that a statement breaks, or null. */
  async function breaks(sql: string, values: unknown[] = []): Promise<string | null> {
    try {
      await db.pool.query(sql, values);
      return null;
    } catch (error) {
      return (error as { constraint?: string }).constraint ?? "another error";
    }
  }

  it("has one owner, who does not leave", async () => {
    expect(await breaks("UPDATE campaign_members SET status = 'removed' WHERE user_id = $1", [ada])).toMatch(
      /^campaign_members_check/,
    );
    const second = insertMember(db.pool, { campaignId, userId: bob, role: "owner" });
    await expect(second).rejects.toMatchObject({ constraint: "campaign_members_owner_idx" });
  });

  it("says when it was archived", async () => {
    expect(await breaks("UPDATE campaigns SET status = 'archived' WHERE id = $1", [campaignId])).toMatch(
      /^campaigns_check/,
    );
  });

  it("keeps the rules it is played with, and those it went on from", async () => {
    const drop = () => breaks("DELETE FROM systems WHERE id = $1", [systemId]);
    expect(await drop()).toMatch(/_fkey$/);
    const later = await insertVersion(db.pool, systemId, compiledPackage(systemId, undefined, "2.0.0"));
    await db.pool.query("INSERT INTO campaign_versions (campaign_id, version_id) VALUES ($1, $2)", [
      campaignId,
      later,
    ]);
    expect(await drop()).toMatch(/_fkey$/);
  });

  const character = (more: {
    owner_id: string | null;
    campaign_id: string | null;
    return_owner_id: string | null;
  }) =>
    breaks(
      `INSERT INTO characters (id, owner_id, campaign_id, return_owner_id, placement_generation, name,
                               system_version_id, extensions, entity_id, state, art, revision, lifecycle,
                               created_at, updated_at)
       VALUES ($1, $2, $3, $4, 0, 'Aria', $5, '[]', 'character', '{}', '{}', 1, 'active', now(), now())`,
      [randomUUID(), more.owner_id, more.campaign_id, more.return_owner_id, versionId],
    );

  it("gives a character to a person or to a campaign, never to both or to nobody", async () => {
    const [nobody, both] = [
      { owner_id: null, campaign_id: null, return_owner_id: null },
      { owner_id: ada, campaign_id: campaignId, return_owner_id: null },
    ];
    expect(await character(nobody)).toMatch(/^characters_check/);
    expect(await character(both)).toMatch(/^characters_check/);
    expect(await character({ owner_id: ada, campaign_id: null, return_owner_id: bob })).toMatch(
      /^characters_check/,
    );
    expect(await character({ owner_id: null, campaign_id: campaignId, return_owner_id: bob })).toBeNull();
  });

  const proposal = (status: string, decidedBy: string | null, templateId: string | null) =>
    breaks(
      `INSERT INTO campaign_proposals (id, campaign_id, submitter_id, membership_generation, kind, content,
                                       image_revision, status, revision, decided_by, decided_at,
                                       approved_template_id, created_at, updated_at)
       VALUES ($1, $2, $3, 1, 'item', '{}', 0, $4, 1, $5, CASE WHEN $5::uuid IS NULL THEN NULL ELSE now() END,
               $6, now(), now())`,
      [randomUUID(), campaignId, bob, status, decidedBy, templateId],
    );

  it("knows who decided a suggestion, and what came of an approved one", async () => {
    expect(await proposal("pending", null, null)).toBeNull();
    expect(await proposal("rejected", ada, null)).toBeNull();
    expect(await proposal("pending", ada, null)).toMatch(/^campaign_proposals_check/);
    expect(await proposal("rejected", null, null)).toMatch(/^campaign_proposals_check/);
    expect(await proposal("approved", ada, null)).toMatch(/^campaign_proposals_check/);
  });
});
