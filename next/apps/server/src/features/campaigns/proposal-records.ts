import type { Proposal, ProposalContent, ProposalStatus } from "@sweetroll/contracts";
import type { ImageDescriptor, TemplateKind } from "@sweetroll/rules/schema";
import { replaceHolderRefs } from "../../kernel/assets.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { isGm, isOpen } from "../../policy/campaigns.ts";
import { type OpenCampaign, openCampaign } from "./records.ts";

// Rows of what players suggest. A player sees their own suggestions of the
// membership they have now, a GM sees everyone's.

export type ProposalRecord = {
  readonly proposalId: string;
  readonly campaignId: string;
  readonly submitterId: string;
  /** The membership in which it was submitted. */
  readonly generation: number;
  readonly kind: TemplateKind;
  readonly content: ProposalContent;
  readonly image: ImageDescriptor | null;
  /** The picture has its own revision; 0 when there never was one. */
  readonly imageRevision: number;
  readonly status: ProposalStatus;
  readonly revision: number;
  readonly decision: Proposal["decision"];
  readonly approvedTemplateId: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A suggestion with whether the person who made it is still in the membership they made it in. */
export type FoundProposal = ProposalRecord & { readonly submitterIsHere: boolean };

type ProposalRow = {
  id: string;
  campaign_id: string;
  submitter_id: string;
  membership_generation: number;
  kind: TemplateKind;
  content: ProposalContent;
  image: ImageDescriptor | null;
  image_revision: number;
  status: ProposalStatus;
  revision: number;
  decided_by: string | null;
  decided_at: Date | null;
  reason: string | null;
  approved_template_id: string | null;
  created_at: Date;
  updated_at: Date;
  submitter_is_here: boolean;
};

const toProposal = (row: ProposalRow): FoundProposal => ({
  proposalId: row.id,
  campaignId: row.campaign_id,
  submitterId: row.submitter_id,
  generation: row.membership_generation,
  kind: row.kind,
  content: row.content,
  image: row.image,
  imageRevision: row.image_revision,
  status: row.status,
  revision: row.revision,
  decision:
    row.decided_by === null || row.decided_at === null
      ? null
      : { actorId: row.decided_by, decidedAt: row.decided_at.toISOString(), reason: row.reason },
  approvedTemplateId: row.approved_template_id,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
  submitterIsHere: row.submitter_is_here,
});

export const proposalJson = ({ generation: _generation, ...proposal }: ProposalRecord): Proposal => {
  const { submitterIsHere: _here, ...shown } = proposal as Omit<FoundProposal, "generation">;
  return shown;
};

/** A suggestion as a GM gets it, with whether it can be approved now. */
export function reviewJson(proposal: FoundProposal, { campaign }: OpenCampaign, hasRoom: boolean): Proposal {
  const reason =
    proposal.status !== "pending"
      ? "already_decided"
      : !isOpen(campaign)
        ? "campaign_archived"
        : !proposal.submitterIsHere
          ? "submitter_inactive"
          : hasRoom
            ? null
            : "catalog_full";
  return { ...proposalJson(proposal), eligibility: { canApprove: reason === null, reason } };
}

const COLUMNS = `p.*, EXISTS (
  SELECT 1 FROM campaign_members m
  WHERE m.campaign_id = p.campaign_id AND m.user_id = p.submitter_id
    AND m.status = 'active' AND m.generation = p.membership_generation) AS submitter_is_here`;
/** What a person sees: everything ($1 is null), or what they ($1) submitted in this membership ($2). */
const SEEN = "($1::uuid IS NULL OR (p.submitter_id = $1 AND p.membership_generation = $2))";
const seenBy = ({ seat }: OpenCampaign, userId: string) =>
  isGm(seat.role) ? [null, null] : [userId, seat.generation];

export type OnProposal = { readonly campaignId: string; readonly proposalId: string };
export type WithProposal = OpenCampaign & { readonly proposal: FoundProposal };

/** A suggestion with its campaign, for who sees it. With `hold` nobody else changes it meanwhile. */
export async function openProposal(
  tx: Queryable,
  principal: Principal,
  { campaignId, proposalId }: OnProposal,
  hold?: "alone" | "shared",
): Promise<WithProposal | undefined> {
  const open = await openCampaign(tx, principal, campaignId, hold);
  if (open === undefined) return undefined;
  const { rows } = await tx.query<ProposalRow>(
    `SELECT ${COLUMNS} FROM campaign_proposals p WHERE ${SEEN} AND p.campaign_id = $3 AND p.id = $4
     ${hold === undefined ? "" : "FOR UPDATE OF p"}`,
    [...seenBy(open, principal.userId), campaignId, proposalId],
  );
  return rows[0] && { ...open, proposal: toProposal(rows[0]) };
}

/** The suggestions that a person sees, the newest first. */
export async function listProposals(
  tx: Queryable,
  open: OpenCampaign,
  userId: string,
  status: ProposalStatus | undefined,
  { limit, after }: After,
) {
  const { rows } = await tx.query<ProposalRow>(
    `SELECT ${COLUMNS} FROM campaign_proposals p
     WHERE ${SEEN} AND p.campaign_id = $3 AND ($4::text IS NULL OR p.status = $4)
       AND ($5::timestamptz IS NULL OR (p.created_at, p.id) < ($5, $6::uuid))
     ORDER BY p.created_at DESC, p.id DESC LIMIT $7`,
    [
      ...seenBy(open, userId),
      open.campaign.campaignId,
      status ?? null,
      after?.[0] ?? null,
      after?.[1] ?? null,
      limit + 1,
    ],
  );
  return pageOf(rows, limit, toProposal, (row) => [row.created_at.toISOString(), row.id]);
}

/** How many suggestions that a person sees wait for a decision. */
export async function countWaitingProposals(
  tx: Queryable,
  open: OpenCampaign,
  userId: string,
): Promise<number> {
  const { rows } = await tx.query<{ count: number }>(
    `SELECT count(*)::integer AS count FROM campaign_proposals p
     WHERE ${SEEN} AND p.campaign_id = $3 AND p.status = 'pending'`,
    [...seenBy(open, userId), open.campaign.campaignId],
  );
  return rows[0]?.count ?? 0;
}

export async function allProposals(tx: Queryable, campaignId: string): Promise<ProposalRecord[]> {
  const { rows } = await tx.query<ProposalRow>(
    `SELECT ${COLUMNS} FROM campaign_proposals p WHERE p.campaign_id = $1 ORDER BY p.id`,
    [campaignId],
  );
  return rows.map(toProposal);
}

/** How many suggestions a campaign has, and how many of a person's in one membership are pending. */
export async function countProposals(
  tx: Queryable,
  campaignId: string,
  submitter: { readonly userId: string; readonly generation: number },
): Promise<{ total: number; pending: number }> {
  const { rows } = await tx.query<{ total: number; pending: number }>(
    `SELECT count(*)::integer AS total,
            (count(*) FILTER (WHERE submitter_id = $2 AND membership_generation = $3 AND status = 'pending'))::integer
              AS pending
     FROM campaign_proposals WHERE campaign_id = $1`,
    [campaignId, submitter.userId, submitter.generation],
  );
  return rows[0] ?? { total: 0, pending: 0 };
}

/** Writes a suggestion with its picture. Returns the image it let go. */
export async function saveProposal(tx: Queryable, proposal: ProposalRecord): Promise<string[]> {
  const { proposalId, image, decision } = proposal;
  await tx.query(
    `INSERT INTO campaign_proposals (id, campaign_id, submitter_id, membership_generation, kind, content, image,
                                     image_revision, status, revision, decided_by, decided_at, reason,
                                     approved_template_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     ON CONFLICT (id) DO UPDATE
       SET image = EXCLUDED.image, image_revision = EXCLUDED.image_revision, status = EXCLUDED.status,
           revision = EXCLUDED.revision, decided_by = EXCLUDED.decided_by, decided_at = EXCLUDED.decided_at,
           reason = EXCLUDED.reason, approved_template_id = EXCLUDED.approved_template_id,
           updated_at = EXCLUDED.updated_at`,
    [
      proposalId,
      proposal.campaignId,
      proposal.submitterId,
      proposal.generation,
      proposal.kind,
      JSON.stringify(proposal.content),
      image && JSON.stringify(image),
      proposal.imageRevision,
      proposal.status,
      proposal.revision,
      decision?.actorId ?? null,
      decision?.decidedAt ?? null,
      decision?.reason ?? null,
      proposal.approvedTemplateId,
      proposal.createdAt,
      proposal.updatedAt,
    ],
  );
  const holder = { holderType: "campaign_proposal", holderId: proposalId };
  return replaceHolderRefs(tx, holder, new Map(image ? [["image", image.fileId]] : []));
}
