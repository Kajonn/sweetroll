import { randomUUID } from "node:crypto";
import type { Proposal, ProposalContent, ProposalDecision, ProposalStatus } from "@sweetroll/contracts";
import type { TemplateKind } from "@sweetroll/rules/schema";
import { type CommandResult, type Feature, reject } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import type { After } from "../../platform/pages.ts";
import { campaignRights, isGm } from "../../policy/campaigns.ts";
import { notFound } from "../systems/services.ts";
import { proposalChanged } from "./changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import {
  countProposals,
  listProposals,
  type OnProposal,
  openProposal,
  type ProposalRecord,
  proposalJson,
  reviewJson,
  saveProposal,
  type WithProposal,
} from "./proposal-records.ts";
import { type OpenCampaign, openCampaign } from "./records.ts";
import { countTemplates, saveTemplate, type TemplateRecord, templateJson } from "./template-records.ts";
import { MAX_TEMPLATES, newTemplate, refuseCrowded, templateTrace } from "./templates.ts";

// Players suggest templates, GMs decide. An approved suggestion becomes a
// template that all players see.

const MAX_PROPOSALS = 500;
const MAX_PENDING = 20;

export type SubmitProposal = OnCampaign & {
  readonly kind: TemplateKind;
  readonly content: ProposalContent;
};
type Submitting = OpenCampaign & { readonly counts: { readonly total: number; readonly pending: number } };

/** The ID is made with the command, so that the decision is the same every time. */
export const submitProposal = (
  proposalId: string = randomUUID(),
): Feature<SubmitProposal, Submitting, ProposalRecord, Proposal> => ({
  ...inCampaign,
  kind: "proposal.submit",
  async load(tx, { campaignId }, principal) {
    // Alone, so that two at once do not make one too many.
    const open = await openCampaign(tx, principal, campaignId, "alone");
    if (open === undefined) return undefined;
    const submitter = { userId: principal.userId, generation: open.seat.generation };
    return { ...open, counts: await countProposals(tx, open.campaign.campaignId, submitter) };
  },
  decide(open, { kind, content }, { principal, now }) {
    const { campaign, seat, counts } = open;
    if (isGm(seat.role)) return reject("forbidden", "Only players suggest templates. A GM adds them.");
    const refused = refuseClosed(open);
    if (refused !== undefined) return refused;
    if (counts.total >= MAX_PROPOSALS || counts.pending >= MAX_PENDING) {
      return reject(
        "too_large",
        `There is room for ${MAX_PROPOSALS} suggestions in a campaign and for ${MAX_PENDING} open ones of yours.`,
      );
    }
    const name = content.name.trim();
    if (name === "") return reject("bad_request", "Give the suggestion a name.");
    if (kind !== "item" && content.defaultQuantity !== undefined) {
      return reject("bad_request", "Only items come in a quantity.");
    }
    const time = now.toISOString();
    const { campaignId } = campaign;
    const proposal: ProposalRecord = {
      proposalId,
      campaignId,
      submitterId: principal.userId,
      generation: seat.generation,
      kind,
      content: { ...content, name },
      image: null,
      imageRevision: 0,
      status: "pending",
      revision: 1,
      decision: null,
      approvedTemplateId: null,
      createdAt: time,
      updatedAt: time,
    };
    const trace = campaignTrace(campaignId, "proposal_submitted", { proposalId });
    return {
      ok: true,
      change: proposal,
      result: proposalJson(proposal),
      ...trace,
      announce: [proposalChanged(proposal)],
    };
  },
  async save(tx, _open, proposal) {
    await saveProposal(tx, proposal);
  },
});

export type DecideProposal = OnProposal & {
  readonly expectedImageRevision?: number | undefined;
} & ({ readonly verdict: "approve" } | { readonly verdict: "reject"; readonly reason?: string | undefined });
type Decided = { readonly proposal: ProposalRecord; readonly template: TemplateRecord | null };

export const decideProposal = (
  templateId: string = randomUUID(),
): Feature<DecideProposal, WithProposal & { readonly count: number }, Decided, ProposalDecision> => ({
  ...inCampaign,
  kind: "proposal.decide",
  revision: ({ proposal }) => proposal.revision,
  async load(tx, target, principal) {
    const open = await openProposal(tx, principal, target, "alone");
    return open && { ...open, count: await countTemplates(tx, open.campaign.campaignId) };
  },
  decide(open, command, { principal, now }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    const { proposal, count } = open;
    if (proposal.status !== "pending") {
      return reject("conflict", `The suggestion is ${proposal.status} already.`);
    }
    const { verdict, expectedImageRevision } = command;
    // Who decides has to have seen the picture that they decide about.
    const seen = expectedImageRevision ?? (verdict === "reject" ? proposal.imageRevision : 0);
    if (seen !== proposal.imageRevision) {
      return reject("conflict", "The picture changed since you read the suggestion. Look at it again.", {
        latestImageRevision: proposal.imageRevision,
      });
    }
    let template: TemplateRecord | null = null;
    if (verdict === "approve") {
      if (!proposal.submitterIsHere) {
        return reject("conflict", "Who suggested this has left the campaign.");
      }
      const crowded = refuseCrowded(count);
      if (crowded !== undefined) return crowded;
      const { campaignId, kind, content, image } = proposal;
      const creatorId = principal.userId;
      const shown = { audience: "all_players" as const, grants: [] };
      template = newTemplate({ templateId, campaignId, creatorId, kind, ...shown, content, image }, now);
    }
    const time = now.toISOString();
    const next = {
      ...proposal,
      status: verdict === "approve" ? ("approved" as const) : ("rejected" as const),
      revision: proposal.revision + 1,
      decision: {
        actorId: principal.userId,
        decidedAt: time,
        reason: command.verdict === "reject" ? (command.reason ?? null) : null,
      },
      approvedTemplateId: template?.templateId ?? null,
      updatedAt: time,
    };
    const created = template && templateTrace(template, "create");
    const trace = campaignTrace(proposal.campaignId, `proposal_${next.status}`, {
      proposalId: proposal.proposalId,
    });
    return {
      ok: true,
      change: { proposal: next, template },
      result: {
        proposal: reviewJson(next, open, count < MAX_TEMPLATES),
        template: template && templateJson(template),
      },
      ...trace,
      activity: created?.activity ?? [],
      announce: [proposalChanged(next), ...(created?.announce ?? [])],
    };
  },
  async save(tx, _open, { proposal, template }) {
    if (template !== null) await saveTemplate(tx, template);
    await saveProposal(tx, proposal);
  },
});

const shownTo = (open: OpenCampaign, count: number) => (proposal: WithProposal["proposal"]) =>
  isGm(open.seat.role) ? reviewJson(proposal, open, count < MAX_TEMPLATES) : proposalJson(proposal);

export async function readProposal(
  tx: Queryable,
  principal: Principal,
  target: OnProposal,
): Promise<CommandResult<Proposal>> {
  const open = await openProposal(tx, principal, target);
  if (open === undefined || !campaignRights(principal, open.seat.role).read) return notFound;
  const count = await countTemplates(tx, open.campaign.campaignId);
  return { ok: true, replayed: false, result: shownTo(open, count)(open.proposal) };
}

export async function listCampaignProposals(
  tx: Queryable,
  principal: Principal,
  { campaignId, status }: OnCampaign & { readonly status?: ProposalStatus | undefined },
  page: After,
): Promise<CommandResult<{ items: Proposal[]; last: string[] | null }>> {
  const entered = await enterCampaign(tx, principal, campaignId);
  if (!entered.ok) return entered;
  const open = entered.result;
  const count = await countTemplates(tx, open.campaign.campaignId);
  const { items, last } = await listProposals(tx, open, principal.userId, status, page);
  return { ok: true, replayed: false, result: { items: items.map(shownTo(open, count)), last } };
}
