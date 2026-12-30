import { randomUUID } from "node:crypto";
import type { Queryable } from "../platform/database.ts";

// Campaign rows for tests that do not go through the campaign's own routes.

export async function insertCampaign(
  db: Queryable,
  campaign: { readonly ownerId: string; readonly versionId: string; readonly campaignId?: string },
): Promise<string> {
  const { ownerId, versionId, campaignId = randomUUID() } = campaign;
  await db.query(
    `INSERT INTO campaigns (id, title, description, system_version_id, extensions, status, revision,
                            access_revision, created_at, updated_at)
     VALUES ($1, 'River Keep', '', $2, '[]', 'active', 1, 1, now(), now())`,
    [campaignId, versionId],
  );
  await insertMember(db, { campaignId, userId: ownerId, role: "owner" });
  return campaignId;
}

export async function insertMember(
  db: Queryable,
  member: { readonly campaignId: string; readonly userId: string; readonly role: string; status?: string },
): Promise<void> {
  await db.query(
    `INSERT INTO campaign_members (campaign_id, user_id, role, status, generation, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 1, now(), now())`,
    [member.campaignId, member.userId, member.role, member.status ?? "active"],
  );
}
