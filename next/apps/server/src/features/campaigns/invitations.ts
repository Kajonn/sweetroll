import { randomUUID } from "node:crypto";
import type {
  InvitationAcceptance,
  InvitationDeclination,
  InvitationPage,
  InvitationReview,
  InvitationStatus,
  InvitedRole,
  IssuedInvitation,
  Member,
} from "@sweetroll/contracts";
import { hashSecret, newSecret } from "../../identity/secrets.ts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  type Rejection,
  reject,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Announcement } from "../../kernel/changes.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { readNames } from "../characters/library.ts";
import type { CharacterServices } from "../characters/services.ts";
import { campaignChanged, changedForGms } from "./changes.ts";
import {
  campaignTrace,
  changedCampaign,
  isActive,
  type OnCampaign,
  onCampaign,
  refuseClosed,
  refuseNotGm,
  refuseNotOwner,
} from "./commands.ts";
import {
  type CampaignRecord,
  findCampaign,
  findMember,
  holdCampaign,
  type OpenCampaign,
  openCampaign,
  saveCampaign,
  saveMember,
} from "./records.ts";

// Invitations. A token lets one person in, once. It is told when it is made
// and only its hash is kept, so nobody can read it again.

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 7;
const MAX_DAYS = 30;
const MAX_MEMBERS = 100;

const invitationChanged = (invitation: Invitation): Announcement =>
  changedForGms(invitation, "invitation", invitation.invitationId, invitation.revision);

type Invitation = {
  readonly invitationId: string;
  readonly campaignId: string;
  readonly intendedRole: InvitedRole;
  readonly tokenHash: string;
  readonly status: InvitationStatus;
  readonly revision: number;
  readonly issuedBy: string;
  readonly expiresAt: string;
  readonly createdAt: string;
};

type InvitationRow = {
  id: string;
  campaign_id: string;
  intended_role: InvitedRole;
  token_hash: string;
  status: InvitationStatus;
  revision: number;
  issued_by: string;
  expires_at: Date;
  created_at: Date;
};

const toInvitation = (row: InvitationRow): Invitation => ({
  invitationId: row.id,
  campaignId: row.campaign_id,
  intendedRole: row.intended_role,
  tokenHash: row.token_hash,
  status: row.status,
  revision: row.revision,
  issuedBy: row.issued_by,
  expiresAt: row.expires_at.toISOString(),
  createdAt: row.created_at.toISOString(),
});

async function saveInvitation(tx: Queryable, invitation: Invitation): Promise<void> {
  await tx.query(
    `INSERT INTO campaign_invitations
       (id, campaign_id, intended_role, token_hash, status, revision, issued_by, expires_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE
       SET token_hash = EXCLUDED.token_hash, status = EXCLUDED.status, revision = EXCLUDED.revision,
           expires_at = EXCLUDED.expires_at`,
    [
      invitation.invitationId,
      invitation.campaignId,
      invitation.intendedRole,
      invitation.tokenHash,
      invitation.status,
      invitation.revision,
      invitation.issuedBy,
      invitation.expiresAt,
      invitation.createdAt,
    ],
  );
}

const issuedJson = (invitation: Invitation): IssuedInvitation => ({
  invitationId: invitation.invitationId,
  campaignId: invitation.campaignId,
  intendedRole: invitation.intendedRole,
  status: invitation.status,
  expiresAt: invitation.expiresAt,
  invitationRevision: invitation.revision,
  issuedBy: invitation.issuedBy,
});

/** The invitations of a campaign, the newest first. */
export async function listInvitations(tx: Queryable, campaignId: string, { limit, after }: After) {
  const { rows } = await tx.query<InvitationRow>(
    `SELECT * FROM campaign_invitations
     WHERE campaign_id = $1 AND ($2::timestamptz IS NULL OR (created_at, id) < ($2, $3::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $4`,
    [campaignId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): InvitationPage["invitations"][number] => {
      const { campaignId: _campaignId, ...invitation } = issuedJson(toInvitation(row));
      return { ...invitation, createdAt: row.created_at.toISOString() };
    },
    (row) => [row.created_at.toISOString(), row.id],
  );
}

/** Until when an invitation holds, or why it cannot hold that long. */
function expiryOf(wanted: string | undefined, now: Date): string | Rejection {
  if (wanted === undefined) return new Date(now.getTime() + DEFAULT_DAYS * DAY_MS).toISOString();
  const time = Date.parse(wanted);
  if (time > now.getTime() && time <= now.getTime() + MAX_DAYS * DAY_MS) return new Date(time).toISOString();
  return reject("bad_request", `An invitation has to expire within the next ${MAX_DAYS} days.`);
}

type Change =
  | { readonly command: "issue"; readonly intendedRole: InvitedRole; readonly expiresAt?: string | undefined }
  | {
      readonly command: "rotate";
      readonly invitationId: string;
      readonly expectedInvitationRevision: number;
      readonly expiresAt?: string | undefined;
    }
  | {
      readonly command: "revoke";
      readonly invitationId: string;
      readonly expectedInvitationRevision: number;
    };
export type ChangeInvitation = OnCampaign & Change;
type Prepared = {
  readonly request: ChangeInvitation;
  /** The ID and the token's hash for the case that the command makes them. */
  readonly newId: string;
  readonly tokenHash: string;
};
type WithInvitation = OpenCampaign & { readonly invitation: Invitation | null };
type Changed = { readonly campaign: CampaignRecord; readonly invitation: Invitation };

const invitationFeature: Feature<Prepared, WithInvitation, Changed, IssuedInvitation> = {
  ...onCampaign,
  kind: "campaign.invitation",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    const open = await openCampaign(tx, principal, request.campaignId, "alone");
    if (open === undefined) return undefined;
    if (request.command === "issue") return { ...open, invitation: null };
    const { rows } = await tx.query<InvitationRow>(
      "SELECT * FROM campaign_invitations WHERE id = $1 AND campaign_id = $2",
      [request.invitationId, request.campaignId],
    );
    // What an outsider cannot see, a player may not see either.
    return rows[0] || refuseNotGm(open) !== undefined
      ? { ...open, invitation: rows[0] ? toInvitation(rows[0]) : null }
      : undefined;
  },
  decide(open, { request, newId, tokenHash }, { principal, now }) {
    const { campaign, invitation } = open;
    const role = request.command === "issue" ? request.intendedRole : invitation?.intendedRole;
    const refused =
      refuseNotGm(open) ?? (role === "co_gm" ? refuseNotOwner(open) : undefined) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    const expiresAt = request.command === "revoke" ? null : expiryOf(request.expiresAt, now);
    if (expiresAt !== null && typeof expiresAt !== "string") return expiresAt;
    let next: Invitation;
    if (request.command === "issue") {
      next = {
        invitationId: newId,
        campaignId: campaign.campaignId,
        intendedRole: request.intendedRole,
        tokenHash,
        status: "pending",
        revision: 1,
        issuedBy: principal.userId,
        expiresAt: expiresAt as string,
        createdAt: now.toISOString(),
      };
    } else {
      if (invitation === null) throw new Error("A change of an invitation has to find it first.");
      if (invitation.revision !== request.expectedInvitationRevision)
        return staleRevision(invitation.revision);
      if (invitation.status !== "pending") {
        return reject(
          "conflict",
          `This invitation is ${invitation.status}. Only a pending one can be changed.`,
        );
      }
      next = {
        ...invitation,
        revision: invitation.revision + 1,
        ...(expiresAt === null ? { status: "revoked" } : { tokenHash, expiresAt }),
      };
    }
    const kind = { issue: "invitation_issued", rotate: "invitation_rotated", revoke: "invitation_revoked" };
    const changed = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: { campaign: changed, invitation: next },
      result: issuedJson(next),
      ...campaignTrace(campaign.campaignId, kind[request.command], { invitationId: next.invitationId }),
      announce: [campaignChanged(changed), invitationChanged(next)],
    };
  },
  async save(tx, { campaign }, next) {
    await saveInvitation(tx, next.invitation);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

/** Makes, renews or takes back an invitation. A new token is in the answer that made it and nowhere else. */
export async function changeInvitation(
  services: CharacterServices,
  principal: Principal,
  request: ChangeInvitation,
  meta: CommandMeta,
): Promise<CommandResult<IssuedInvitation>> {
  const token = newSecret();
  const command = { request, newId: randomUUID(), tokenHash: hashSecret(token) };
  const outcome = await runCommand(services.kernel, invitationFeature, principal, command, meta);
  if (!outcome.ok || request.command === "revoke") return outcome;
  const told = outcome.replayed ? { tokenUnavailable: true as const } : { token };
  return { ...outcome, result: { ...outcome.result, ...told } };
}

/** One answer for a token that was never one, was used, taken back or replaced, or came too late. */
const UNAVAILABLE = failure("not_found", "This invitation cannot be used. Ask for a new one.");

type Offer = { readonly invitation: Invitation; readonly campaign: CampaignRecord };

/** What a token offers now. With `hold` nobody else can use it before the transaction ends. */
async function findOffer(tx: Queryable, token: string, hold = false): Promise<Offer | undefined> {
  const pending = async () => {
    const { rows } = await tx.query<InvitationRow>(
      `SELECT i.* FROM campaign_invitations i JOIN campaigns c ON c.id = i.campaign_id
       WHERE i.token_hash = $1 AND i.status = 'pending' AND i.expires_at > now() AND c.status = 'active'`,
      [hashSecret(token)],
    );
    return rows[0];
  };
  let row = await pending();
  if (row !== undefined && hold) {
    await holdCampaign(tx, row.campaign_id, "alone");
    row = await pending();
  }
  const campaign = row && (await findCampaign(tx, row.campaign_id));
  return row && campaign && { invitation: toInvitation(row), campaign };
}

export async function reviewInvitation(
  { pool }: CharacterServices,
  token: string,
): Promise<CommandResult<InvitationReview>> {
  const offer = await findOffer(pool, token);
  if (offer === undefined) return UNAVAILABLE;
  const { invitation, campaign } = offer;
  const { composition } = campaign;
  const [{ rows }, { rules }] = await Promise.all([
    pool.query<{ display_name: string | null }>(
      "SELECT display_name FROM users WHERE id = $1 AND status = 'active'",
      [invitation.issuedBy],
    ),
    readNames(pool, { composition, placement: null }),
  ]);
  const result: InvitationReview = {
    invitationId: invitation.invitationId,
    campaignId: campaign.campaignId,
    campaignTitle: campaign.title,
    systemVersionId: composition.systemVersionId,
    systemName: rules.systemName,
    inviterDisplayName: rows[0]?.display_name ?? "Unknown member",
    intendedRole: invitation.intendedRole,
    expiresAt: invitation.expiresAt,
    invitationRevision: invitation.revision,
    accessRevision: campaign.accessRevision,
  };
  return { ok: true, replayed: false, result };
}

export type AnswerInvitation = OnCampaign & {
  readonly token: string;
  readonly expectedInvitationRevision: number;
  readonly reviewedAccessRevision: number;
};
type Answering = Offer & { readonly member: Member | undefined; readonly members: number };

const loadOffer: Feature<AnswerInvitation, Answering, unknown, unknown>["load"] = async (
  tx,
  { campaignId, token },
  principal,
) => {
  const offer = await findOffer(tx, token, true);
  if (offer?.campaign.campaignId !== campaignId.toLowerCase()) return undefined;
  const { rows } = await tx.query<{ count: number }>(
    "SELECT count(*)::integer AS count FROM campaign_members WHERE campaign_id = $1 AND status = 'active'",
    [offer.campaign.campaignId],
  );
  const member = await findMember(tx, offer.campaign.campaignId, principal.userId);
  return { ...offer, member, members: rows[0]?.count ?? 0 };
};

/** Why this is not what the person reviewed, if it is not. */
function refuseUnreviewed(
  { invitation, campaign }: Offer,
  { expectedInvitationRevision, reviewedAccessRevision }: AnswerInvitation,
): Rejection | undefined {
  return invitation.revision === expectedInvitationRevision &&
    campaign.accessRevision === reviewedAccessRevision
    ? undefined
    : reject("conflict", "The invitation or the campaign changed since you read it. Review it again.");
}

const acceptFeature: Feature<
  AnswerInvitation,
  Answering,
  Changed & { readonly member: Member },
  InvitationAcceptance
> = {
  kind: "campaign.accept_invitation",
  scope: "campaigns:write",
  load: loadOffer,
  canAccess: () => true,
  decide(offer, command, { principal, now }) {
    const { invitation, campaign, member, members } = offer;
    const refused = refuseUnreviewed(offer, command);
    if (refused !== undefined) return refused;
    if (isActive(member)) return reject("bad_request", "You are in this campaign already.");
    if (members >= MAX_MEMBERS) return reject("conflict", `A campaign has room for ${MAX_MEMBERS} people.`);
    const time = now.toISOString();
    const { campaignId } = campaign;
    const joined: Member = {
      campaignId,
      userId: principal.userId,
      role: invitation.intendedRole,
      status: "active",
      generation: member?.generation ?? 1,
      createdAt: member?.createdAt ?? time,
      updatedAt: time,
    };
    const { invitationId } = invitation;
    const changed = changedCampaign(campaign, now, "access");
    const used: Invitation = { ...invitation, status: "accepted", revision: invitation.revision + 1 };
    return {
      ok: true,
      change: { campaign: changed, invitation: used, member: joined },
      result: { invitationId, campaignId, membership: joined, membershipGeneration: joined.generation },
      ...campaignTrace(campaignId, "invitation_accepted", { invitationId }),
      announce: [campaignChanged(changed), invitationChanged(used)],
    };
  },
  async save(tx, { campaign }, next) {
    await saveInvitation(tx, next.invitation);
    await saveMember(tx, next.member);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

const declineFeature: Feature<AnswerInvitation, Answering, Invitation, InvitationDeclination> = {
  kind: "campaign.decline_invitation",
  scope: "campaigns:write",
  load: loadOffer,
  canAccess: () => true,
  decide(offer, command) {
    const { invitation, campaign } = offer;
    const refused = refuseUnreviewed(offer, command);
    if (refused !== undefined) return refused;
    const { invitationId } = invitation;
    const { campaignId } = campaign;
    const declined: Invitation = { ...invitation, status: "declined", revision: invitation.revision + 1 };
    return {
      ok: true,
      change: declined,
      result: { invitationId, campaignId, status: "declined" },
      ...campaignTrace(campaignId, "invitation_declined", { invitationId }),
      announce: [invitationChanged(declined)],
    };
  },
  save: (tx, _offer, invitation) => saveInvitation(tx, invitation),
};

const orUnavailable = <Result>(outcome: CommandResult<Result>): CommandResult<Result> =>
  !outcome.ok && outcome.code === "not_found" ? UNAVAILABLE : outcome;

export const acceptInvitation = async (
  { kernel }: CharacterServices,
  principal: Principal,
  answer: AnswerInvitation,
  meta: CommandMeta,
): Promise<CommandResult<InvitationAcceptance>> =>
  orUnavailable(await runCommand(kernel, acceptFeature, principal, answer, meta));

export const declineInvitation = async (
  { kernel }: CharacterServices,
  principal: Principal,
  answer: AnswerInvitation,
  meta: CommandMeta,
): Promise<CommandResult<InvitationDeclination>> =>
  orUnavailable(await runCommand(kernel, declineFeature, principal, answer, meta));
