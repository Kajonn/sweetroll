import type { CampaignTemplate, Lifecycle, TemplateAudience, TemplateGrants } from "@sweetroll/contracts";
import type { TemplateContent } from "@sweetroll/rules";
import type { ImageDescriptor, TemplateKind } from "@sweetroll/rules/schema";
import { type AssetHolder, replaceHolderRefs } from "../../kernel/assets.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import type { Reach } from "../../policy/campaigns.ts";
import { type Condition, inReach } from "../../policy/reach-sql.ts";

// Rows of a campaign's own templates and who sees them.

export type TemplateRecord = {
  readonly templateId: string;
  readonly campaignId: string;
  readonly creatorId: string;
  readonly kind: TemplateKind;
  readonly audience: TemplateAudience;
  /** The selected players, in the membership they have now. */
  readonly grants: TemplateGrants;
  readonly content: TemplateContent;
  readonly image: ImageDescriptor | null;
  readonly status: Lifecycle;
  readonly revision: number;
  /** Rises when the content or the art changes. */
  readonly contentRevision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
};

type TemplateRow = {
  id: string;
  campaign_id: string;
  creator_id: string;
  kind: TemplateKind;
  audience: TemplateAudience;
  grants: TemplateGrants;
  content: TemplateContent;
  image: ImageDescriptor | null;
  status: Lifecycle;
  revision: number;
  content_revision: number;
  created_at: Date;
  updated_at: Date;
};

const toTemplate = (row: TemplateRow): TemplateRecord => ({
  templateId: row.id,
  campaignId: row.campaign_id,
  creatorId: row.creator_id,
  kind: row.kind,
  audience: row.audience,
  grants: row.grants,
  content: row.content,
  image: row.image,
  status: row.status,
  revision: row.revision,
  contentRevision: row.content_revision,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/** A template as a GM gets it, or as a player does, who is not told whom else it is shown to. */
export const templateJson = (
  { image, ...template }: TemplateRecord,
  reader: "gm" | "player" = "gm",
): CampaignTemplate => ({
  ...template,
  ...(reader === "player" && { grants: [] }),
  ...(image !== null && { image }),
});

const COLUMNS = `t.*, coalesce(
  (SELECT jsonb_agg(jsonb_build_object('userId', x.user_id, 'generation', m.generation) ORDER BY x.user_id)
   FROM campaign_template_readers x
     JOIN campaign_members m ON m.campaign_id = t.campaign_id AND m.user_id = x.user_id
   WHERE x.template_id = t.id), '[]') AS grants`;

/** Of a campaign's templates `t`, those that a person sees. None is anybody's own. */
const templatesSeen = (reach: Reach, userId: string, first: number): Condition =>
  inReach(
    reach,
    userId,
    {
      audience: "t.audience",
      own: "t.creator_id",
      named: "SELECT x.user_id FROM campaign_template_readers x WHERE x.template_id = t.id",
    },
    first,
  );

type Reader = { readonly reach: Reach; readonly userId: string };

/** One template that the person sees, archived or not. */
export async function findTemplate(
  tx: Queryable,
  { campaignId, templateId }: { readonly campaignId: string; readonly templateId: string },
  { reach, userId }: Reader,
  lock?: "UPDATE" | "SHARE",
): Promise<TemplateRecord | undefined> {
  const seen = templatesSeen(reach, userId, 3);
  const { rows } = await tx.query<TemplateRow>(
    `SELECT ${COLUMNS} FROM campaign_templates t WHERE t.campaign_id = $1 AND t.id = $2 AND ${seen.sql}
     ${lock === undefined ? "" : `FOR ${lock} OF t`}`,
    [campaignId, templateId, ...seen.params],
  );
  return rows[0] && toTemplate(rows[0]);
}

type ListedTemplates = Reader & {
  readonly campaignId: string;
  readonly status: Lifecycle;
  readonly kind?: TemplateKind | undefined;
};

export async function listTemplates(
  tx: Queryable,
  { campaignId, reach, userId, status, kind }: ListedTemplates,
  { limit, after }: After,
) {
  const seen = templatesSeen(reach, userId, 6);
  const { rows } = await tx.query<TemplateRow>(
    `SELECT ${COLUMNS} FROM campaign_templates t
     WHERE t.campaign_id = $1 AND t.status = $2 AND ($3::text IS NULL OR t.kind = $3)
       AND ($4::uuid IS NULL OR t.id > $4) AND ${seen.sql}
     ORDER BY t.id LIMIT $5`,
    [campaignId, status, kind ?? null, after?.[0] ?? null, limit + 1, ...seen.params],
  );
  return pageOf(rows, limit, toTemplate, (row) => [row.id]);
}

/** How many templates that are not archived show to the person. */
export async function countShownTemplates(
  tx: Queryable,
  campaignId: string,
  { reach, userId }: Reader,
): Promise<number> {
  const seen = templatesSeen(reach, userId, 2);
  const { rows } = await tx.query<{ count: number }>(
    `SELECT count(*)::integer AS count FROM campaign_templates t
     WHERE t.campaign_id = $1 AND t.status = 'active' AND ${seen.sql}`,
    [campaignId, ...seen.params],
  );
  return rows[0]?.count ?? 0;
}

/** Every template of a campaign, held until the transaction ends when `lock` is set. */
export async function allTemplates(
  tx: Queryable,
  campaignId: string,
  { lock = false } = {},
): Promise<TemplateRecord[]> {
  const { rows } = await tx.query<TemplateRow>(
    `SELECT ${COLUMNS} FROM campaign_templates t WHERE t.campaign_id = $1 ORDER BY t.id
     ${lock ? "FOR UPDATE OF t" : ""}`,
    [campaignId],
  );
  return rows.map(toTemplate);
}

/** The templates that anyone in the campaign can put on a sheet. */
export async function placeableTemplates(tx: Queryable, campaignId: string): Promise<TemplateRecord[]> {
  const { rows } = await tx.query<TemplateRow>(
    `SELECT t.*, '[]'::jsonb AS grants FROM campaign_templates t
     WHERE t.campaign_id = $1 AND t.status = 'active' AND t.audience = 'all_players' ORDER BY t.id`,
    [campaignId],
  );
  return rows.map(toTemplate);
}

export async function countTemplates(tx: Queryable, campaignId: string): Promise<number> {
  const { rows } = await tx.query<{ count: number }>(
    "SELECT count(*)::integer AS count FROM campaign_templates WHERE campaign_id = $1",
    [campaignId],
  );
  return rows[0]?.count ?? 0;
}

const holderOf = (templateId: string): AssetHolder => ({
  holderType: "campaign_template",
  holderId: templateId,
});

/** Writes a template with its readers and its art. Returns the image it let go. */
export async function saveTemplate(tx: Queryable, template: TemplateRecord): Promise<string[]> {
  const { templateId, image } = template;
  await tx.query(
    `INSERT INTO campaign_templates (id, campaign_id, creator_id, kind, audience, content, image, status,
                                     revision, content_revision, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (id) DO UPDATE
       SET audience = EXCLUDED.audience, content = EXCLUDED.content, image = EXCLUDED.image,
           status = EXCLUDED.status, revision = EXCLUDED.revision,
           content_revision = EXCLUDED.content_revision, updated_at = EXCLUDED.updated_at`,
    [
      templateId,
      template.campaignId,
      template.creatorId,
      template.kind,
      template.audience,
      JSON.stringify(template.content),
      image && JSON.stringify(image),
      template.status,
      template.revision,
      template.contentRevision,
      template.createdAt,
      template.updatedAt,
    ],
  );
  const readers = template.grants.map(({ userId }) => userId);
  await tx.query("DELETE FROM campaign_template_readers WHERE template_id = $1 AND user_id <> ALL($2)", [
    templateId,
    readers,
  ]);
  await tx.query(
    `INSERT INTO campaign_template_readers (template_id, user_id) SELECT $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [templateId, readers],
  );
  return replaceHolderRefs(tx, holderOf(templateId), new Map(image ? [["image", image.fileId]] : []));
}
