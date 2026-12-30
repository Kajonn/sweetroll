import type { Member } from "@sweetroll/contracts";
import { type CommandResult, type Feature, failure, type Rejection, reject } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AuditEntry } from "../../kernel/records.ts";
import type { Queryable } from "../../platform/database.ts";
import { campaignRights, isGm, isOpen } from "../../policy/campaigns.ts";
import { notFound } from "../systems/services.ts";
import { type CampaignRecord, type OpenCampaign, openCampaign } from "./records.ts";

// What the commands and reads of a campaign have in common.

export type OnCampaign = { readonly campaignId: string };

/**
 * What every command in a campaign shares. A retry gets its stored answer only
 * while the person is still a member.
 */
export const inCampaign = {
  scope: "campaigns:write",
  replay: "while_allowed",
  canAccess: (principal: Principal, { seat }: Pick<OpenCampaign, "seat">) =>
    campaignRights(principal, seat.role).act,
} as const;

/** A change of the campaign itself, at the revision that the person read. */
export const onCampaign = {
  ...inCampaign,
  load: (tx, { campaignId }, principal) => openCampaign(tx, principal, campaignId, "alone"),
  revision: ({ campaign }) => campaign.revision,
} satisfies Partial<Feature<OnCampaign, OpenCampaign, unknown, unknown>>;

export const refuseNotGm = ({ seat }: Pick<OpenCampaign, "seat">): Rejection | undefined =>
  isGm(seat.role) ? undefined : reject("forbidden", "Only a GM can do this.");

export const refuseNotOwner = ({ seat }: Pick<OpenCampaign, "seat">): Rejection | undefined =>
  seat.role === "owner" ? undefined : reject("forbidden", "Only the campaign's owner can do this.");

export const refuseClosed = ({ campaign }: Pick<OpenCampaign, "campaign">): Rejection | undefined =>
  isOpen(campaign) ? undefined : reject("conflict", "The campaign is archived. Recover it first.");

/** The next revision of a campaign. `access` when someone may now do something else than before. */
export function changedCampaign(
  campaign: CampaignRecord,
  now: Date,
  touches: "access" | "content",
  change: Partial<CampaignRecord> = {},
): CampaignRecord {
  return {
    ...campaign,
    ...change,
    revision: campaign.revision + 1,
    accessRevision: campaign.accessRevision + (touches === "access" ? 1 : 0),
    updatedAt: now.toISOString(),
  };
}

/** What a change of a campaign leaves behind besides its activity. */
export const campaignTrace = (
  campaignId: string,
  kind: string,
  details: Readonly<Record<string, unknown>> = {},
): { audit: AuditEntry[]; topics: string[] } => ({
  audit: [{ scopeType: "campaign", scopeId: campaignId, kind, details }],
  topics: [`campaign:${campaignId}`],
});

/** The campaign for a read by one of its members, or by one of its GMs. */
export async function enterCampaign(
  tx: Queryable,
  principal: Principal,
  campaignId: string,
  as: "member" | "gm" = "member",
): Promise<CommandResult<OpenCampaign>> {
  const open = await openCampaign(tx, principal, campaignId);
  if (open === undefined || !campaignRights(principal, open.seat.role).read) return notFound;
  const refused = as === "gm" ? refuseNotGm(open) : undefined;
  if (refused !== undefined) return failure(refused.code, refused.message);
  return { ok: true, replayed: false, result: open };
}

type ActiveMember = Member & { readonly status: "active" };

export const isActive = (member: Member | undefined): member is ActiveMember => member?.status === "active";
