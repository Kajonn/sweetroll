import type {
  Campaign,
  CampaignPage,
  Composition,
  Lifecycle,
  Member,
  MemberRole,
} from "@sweetroll/contracts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import type { Seat } from "../../policy/campaigns.ts";
import { writeVersionUses } from "../systems/version-uses.ts";

// Rows of campaigns and their members as plain JSON values.

export type CampaignRecord = {
  readonly campaignId: string;
  readonly ownerId: string;
  readonly title: string;
  readonly description: string;
  /** The rules that the campaign and all of its characters are played with. */
  readonly composition: Composition;
  /** The rules before the last change of rules; null when there is no way back. */
  readonly previousComposition: Composition | null;
  readonly status: Lifecycle;
  readonly revision: number;
  /** Rises with every change of who may do what. */
  readonly accessRevision: number;
  readonly archivedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A campaign with what the person who asks is in it. */
export type OpenCampaign = { readonly campaign: CampaignRecord; readonly seat: Seat };

type CampaignRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  system_version_id: string;
  extensions: Composition["extensions"];
  previous_composition: Composition | null;
  status: Lifecycle;
  revision: number;
  access_revision: number;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const toCampaign = (row: CampaignRow): CampaignRecord => ({
  campaignId: row.id,
  ownerId: row.owner_id,
  title: row.title,
  description: row.description,
  composition: { systemVersionId: row.system_version_id, extensions: row.extensions },
  previousComposition: row.previous_composition,
  status: row.status,
  revision: row.revision,
  accessRevision: row.access_revision,
  archivedAt: row.archived_at?.toISOString() ?? null,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export const campaignJson = ({
  composition,
  previousComposition: _previous,
  ...campaign
}: CampaignRecord): Campaign => ({ ...campaign, systemVersionId: composition.systemVersionId });

const OWNER =
  "(SELECT o.user_id FROM campaign_members o WHERE o.campaign_id = c.id AND o.role = 'owner') AS owner_id";

/** Whoever changes the campaign holds it alone; whoever changes something in it shares it with others who do. */
export type Hold = "alone" | "shared";

/** Holds a campaign until the transaction ends, before anything in it. */
export async function holdCampaign(tx: Queryable, campaignId: string, hold: Hold): Promise<void> {
  const strength = hold === "alone" ? "UPDATE" : "SHARE";
  await tx.query(`SELECT 1 FROM campaigns WHERE id = $1 FOR ${strength}`, [campaignId]);
}

export async function findCampaign(tx: Queryable, campaignId: string): Promise<CampaignRecord | undefined> {
  const { rows } = await tx.query<CampaignRow>(`SELECT c.*, ${OWNER} FROM campaigns c WHERE c.id = $1`, [
    campaignId,
  ]);
  return rows[0] && toCampaign(rows[0]);
}

/** The campaign, when the person is a member of it. */
export async function openCampaign(
  tx: Queryable,
  { userId }: Principal,
  campaignId: string,
  hold?: Hold,
): Promise<OpenCampaign | undefined> {
  // In its own statement, so that the next one reads the members as they are
  // after whatever this waited for.
  if (hold !== undefined) await holdCampaign(tx, campaignId, hold);
  const { rows } = await tx.query<CampaignRow & { role: MemberRole; generation: number }>(
    `SELECT c.*, ${OWNER}, m.role, m.generation
     FROM campaigns c JOIN campaign_members m
       ON m.campaign_id = c.id AND m.user_id = $2 AND m.status = 'active'
     WHERE c.id = $1`,
    [campaignId, userId],
  );
  const row = rows[0];
  return row && { campaign: toCampaign(row), seat: { role: row.role, generation: row.generation } };
}

const writeVersions = (tx: Queryable, campaign: CampaignRecord): Promise<void> =>
  writeVersionUses(tx, "campaign", campaign.campaignId, [campaign.composition, campaign.previousComposition]);

export async function insertCampaign(tx: Queryable, campaign: CampaignRecord): Promise<void> {
  await tx.query(
    `INSERT INTO campaigns (id, title, description, system_version_id, extensions, status, revision,
                            access_revision, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      campaign.campaignId,
      campaign.title,
      campaign.description,
      campaign.composition.systemVersionId,
      JSON.stringify(campaign.composition.extensions),
      campaign.status,
      campaign.revision,
      campaign.accessRevision,
      campaign.createdAt,
      campaign.updatedAt,
    ],
  );
  await writeVersions(tx, campaign);
}

export async function saveCampaign(
  tx: Queryable,
  before: CampaignRecord,
  after: CampaignRecord,
): Promise<void> {
  await tx.query(
    `UPDATE campaigns SET title = $2, description = $3, system_version_id = $4, extensions = $5,
       previous_composition = $6, status = $7, revision = $8, access_revision = $9, archived_at = $10,
       updated_at = $11
     WHERE id = $1`,
    [
      after.campaignId,
      after.title,
      after.description,
      after.composition.systemVersionId,
      JSON.stringify(after.composition.extensions),
      after.previousComposition && JSON.stringify(after.previousComposition),
      after.status,
      after.revision,
      after.accessRevision,
      after.archivedAt,
      after.updatedAt,
    ],
  );
  if (after.composition !== before.composition || after.previousComposition !== before.previousComposition) {
    await writeVersions(tx, after);
  }
}

/** The campaigns that a person is in, the newest first. */
export async function listCampaigns(tx: Queryable, userId: string, { limit, after }: After) {
  type Row = Pick<
    CampaignRow,
    "id" | "title" | "status" | "revision" | "access_revision" | "created_at" | "updated_at"
  > & { role: MemberRole; owner_name: string | null; system_name: string; characters: string[] };
  const { rows } = await tx.query<Row>(
    `SELECT c.id, c.title, c.status, c.revision, c.access_revision, c.created_at, c.updated_at, m.role,
            s.name AS system_name,
            (SELECT u.display_name FROM campaign_members o JOIN users u ON u.id = o.user_id
             WHERE o.campaign_id = c.id AND o.role = 'owner') AS owner_name,
            ARRAY(SELECT ch.name FROM character_controllers k JOIN characters ch ON ch.id = k.character_id
                  WHERE k.user_id = $1 AND ch.campaign_id = c.id AND ch.lifecycle = 'active'
                  ORDER BY ch.created_at, ch.id) AS characters
     FROM campaign_members m JOIN campaigns c ON c.id = m.campaign_id
       JOIN system_versions v ON v.id = c.system_version_id JOIN systems s ON s.id = v.system_id
     WHERE m.user_id = $1 AND m.status = 'active'
       AND ($2::timestamptz IS NULL OR (c.created_at, c.id) < ($2, $3::uuid))
     ORDER BY c.created_at DESC, c.id DESC LIMIT $4`,
    [userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): CampaignPage["campaigns"][number] => ({
      campaignId: row.id,
      title: row.title,
      status: row.status,
      revision: row.revision,
      accessRevision: row.access_revision,
      updatedAt: row.updated_at.toISOString(),
      role: row.role,
      ownerName: row.owner_name,
      systemName: row.system_name,
      characters: row.characters,
    }),
    (row) => [row.created_at.toISOString(), row.id],
  );
}

type MemberRow = {
  campaign_id: string;
  user_id: string;
  role: MemberRole;
  status: Member["status"];
  generation: number;
  created_at: Date;
  updated_at: Date;
};

const toMember = (row: MemberRow): Member => ({
  campaignId: row.campaign_id,
  userId: row.user_id,
  role: row.role,
  status: row.status,
  generation: row.generation,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

export async function findMember(
  tx: Queryable,
  campaignId: string,
  userId: string,
): Promise<Member | undefined> {
  const { rows } = await tx.query<MemberRow>(
    "SELECT * FROM campaign_members WHERE campaign_id = $1 AND user_id = $2",
    [campaignId, userId],
  );
  return rows[0] && toMember(rows[0]);
}

export async function saveMember(tx: Queryable, member: Member): Promise<void> {
  await tx.query(
    `INSERT INTO campaign_members (campaign_id, user_id, role, status, generation, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (campaign_id, user_id) DO UPDATE
       SET role = EXCLUDED.role, status = EXCLUDED.status, generation = EXCLUDED.generation,
           updated_at = EXCLUDED.updated_at`,
    [
      member.campaignId,
      member.userId,
      member.role,
      member.status,
      member.generation,
      member.createdAt,
      member.updatedAt,
    ],
  );
}

/** Who is and was in the campaign, the last to come first. Only who still is has a name. */
export async function listMembers(tx: Queryable, campaignId: string, { limit, after }: After) {
  const { rows } = await tx.query<MemberRow & { display_name: string | null }>(
    `SELECT m.*, CASE WHEN m.status = 'active' THEN u.display_name END AS display_name
     FROM campaign_members m JOIN users u ON u.id = m.user_id
     WHERE m.campaign_id = $1 AND ($2::timestamptz IS NULL OR (m.created_at, m.user_id) < ($2, $3::uuid))
     ORDER BY m.created_at DESC, m.user_id DESC LIMIT $4`,
    [campaignId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): Member => ({ ...toMember(row), displayName: row.display_name }),
    (row) => [row.created_at.toISOString(), row.user_id],
  );
}

/** Those of the people who are members now, with what they are. */
export async function activeMembers(
  tx: Queryable,
  campaignId: string,
  userIds: readonly string[],
): Promise<Map<string, Seat>> {
  if (userIds.length === 0) return new Map();
  const { rows } = await tx.query<{ user_id: string; role: MemberRole; generation: number }>(
    `SELECT user_id, role, generation FROM campaign_members
     WHERE campaign_id = $1 AND user_id = ANY($2) AND status = 'active'`,
    [campaignId, userIds],
  );
  return new Map(rows.map(({ user_id, role, generation }) => [user_id, { role, generation }]));
}
