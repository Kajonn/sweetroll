import type { InvitedRole, Member } from "@sweetroll/contracts";
import { type Feature, reject } from "../../kernel/command.ts";
import type { Queryable } from "../../platform/database.ts";
import { isGm } from "../../policy/campaigns.ts";
import { characterChanged, characterEvent } from "../characters/events.ts";
import { type CharacterRecord, campaignCharacters, saveCharacter } from "../characters/records.ts";
import { campaignChanged } from "./changes.ts";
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
  findMember,
  type OpenCampaign,
  openCampaign,
  saveCampaign,
  saveMember,
} from "./records.ts";

// Who the GMs are, and leaving. The owner stays the owner.

type OnMember = OnCampaign & { readonly userId: string };
type WithMember = OpenCampaign & { readonly member: Member };
type ChangedMember = { readonly campaign: CampaignRecord; readonly member: Member };

export const changeRole: Feature<
  OnMember & { readonly role: InvitedRole },
  WithMember,
  ChangedMember,
  Member
> = {
  ...onCampaign,
  kind: "campaign.role",
  async load(tx, { campaignId, userId }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "alone");
    const member = open && (await findMember(tx, campaignId, userId));
    return open && isActive(member) ? { ...open, member } : undefined;
  },
  decide(open, { role }, { now }) {
    const { campaign, member } = open;
    const refused = refuseNotOwner(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (member.role === "owner") return reject("bad_request", "The owner of a campaign stays its owner.");
    const next: Member = { ...member, role, updatedAt: now.toISOString() };
    const changed = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: { campaign: changed, member: next },
      result: next,
      ...campaignTrace(campaign.campaignId, "member_role_changed", {
        userId: member.userId,
        from: member.role,
        to: role,
      }),
      announce: [campaignChanged(changed, "access")],
    };
  },
  async save(tx, { campaign }, next) {
    await saveMember(tx, next.member);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

type Leaving = WithMember & { readonly brought: readonly CharacterRecord[] };
type Left = ChangedMember & { readonly home: readonly CharacterRecord[] };

/** A character as it goes home to who brought it. */
function sentHome(character: CharacterRecord, ownerId: string, now: Date): CharacterRecord {
  return {
    ...character,
    ownerId,
    placement: null,
    placementGeneration: character.placementGeneration + 1,
    revision: character.revision + 1,
    updatedAt: now.toISOString(),
  };
}

const { replay: _always, ...endsAccess } = onCampaign;

/** Removes a member, or leaves. Who left still gets the answer when they repeat it. */
export const removeMember: Feature<OnMember, Leaving, Left, Member> = {
  ...endsAccess,
  kind: "campaign.remove_member",
  async load(tx, { campaignId, userId }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "alone");
    const member = open && (await findMember(tx, campaignId, userId));
    if (open === undefined || !isActive(member)) return undefined;
    const brought = await campaignCharacters(tx, campaignId, { broughtBy: userId, lock: true });
    return { ...open, member, brought };
  },
  decide(open, _command, { principal, now }) {
    const { campaign, member, brought } = open;
    const { campaignId } = campaign;
    if (member.role === "owner") {
      return reject("bad_request", "The owner cannot leave. Archive the campaign instead.");
    }
    // Anyone may leave, also when the campaign is archived.
    if (member.userId !== principal.userId) {
      const refused =
        refuseNotGm(open) ?? (isGm(member.role) ? refuseNotOwner(open) : undefined) ?? refuseClosed(open);
      if (refused !== undefined) return refused;
    }
    const next: Member = {
      ...member,
      status: "removed",
      generation: member.generation + 1,
      updatedAt: now.toISOString(),
    };
    const home = brought.map((character) => sentHome(character, member.userId, now));
    const events = home.map((character) => characterEvent(character, "character_returned", { campaignId }));
    const trace = campaignTrace(campaignId, "member_removed", { userId: member.userId });
    const changed = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: { campaign: changed, member: next, home },
      result: next,
      activity: events.flatMap(({ activity }) => activity),
      audit: [...trace.audit, ...events.flatMap(({ audit }) => audit)],
      announce: [
        campaignChanged(changed, "access"),
        ...home.flatMap((after, index) => characterChanged(after, { before: brought[index] ?? after })),
      ],
    };
  },
  async save(tx, { campaign, brought }, next) {
    const before = new Map(brought.map((character) => [character.characterId, character]));
    for (const character of next.home) {
      await saveCharacter(tx, before.get(character.characterId) as CharacterRecord, character);
    }
    await dropTies(tx, campaign.campaignId, next.member.userId);
    await saveMember(tx, next.member);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

/**
 * Takes a person who leaves off everything that names them: the characters
 * they play or were offered, and what was shown to them by name.
 */
async function dropTies(tx: Queryable, campaignId: string, userId: string): Promise<void> {
  const characters = "SELECT id FROM characters WHERE campaign_id = $1";
  const params = [campaignId, userId];
  await tx.query(
    `DELETE FROM character_controllers WHERE user_id = $2 AND character_id IN (${characters})`,
    params,
  );
  // A character that went home is offered to nobody.
  await tx.query(
    `DELETE FROM character_designations d USING characters ch
     WHERE ch.id = d.character_id
       AND ((ch.campaign_id = $1 AND $2 IN (d.user_id, d.designated_by)) OR ch.owner_id = $2)`,
    params,
  );
  await tx.query(
    `DELETE FROM campaign_note_readers WHERE user_id = $2
       AND note_id IN (SELECT id FROM campaign_notes WHERE campaign_id = $1)`,
    params,
  );
  await tx.query(
    `DELETE FROM campaign_template_readers WHERE user_id = $2
       AND template_id IN (SELECT id FROM campaign_templates WHERE campaign_id = $1)`,
    params,
  );
}
