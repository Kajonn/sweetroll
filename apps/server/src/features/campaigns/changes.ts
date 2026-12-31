import { type Announcement, anyOf, type Audience, GMS } from "../../kernel/changes.ts";
import { audienceOf } from "../../policy/campaigns.ts";
import type { NoteRecord } from "./note-records.ts";
import type { ProposalRecord } from "./proposal-records.ts";
import type { CampaignRecord } from "./records.ts";
import type { TemplateRecord } from "./template-records.ts";

// Who hears of a change in a campaign. Whoever could see a thing until now
// hears of the change that takes it away, so that it leaves their screen.

type OnCampaign = Pick<CampaignRecord, "campaignId">;

const inCampaign = (
  { campaignId }: OnCampaign,
  change: Pick<Announcement, "type" | "id" | "revision" | "to">,
): Announcement => ({ topic: `campaign:${campaignId}`, ...change });

/** The campaign has another revision. `access` when a member may now do something else, or is gone. */
export const campaignChanged = (
  campaign: Pick<CampaignRecord, "campaignId" | "revision">,
  touches?: "access",
): Announcement => ({
  ...inCampaign(campaign, {
    type: "campaign",
    id: campaign.campaignId,
    revision: campaign.revision,
    to: "everyone",
  }),
  ...(touches === "access" && { access: true }),
});

const readersOf = ({ audience, creatorId, readers }: NoteRecord): Audience =>
  audienceOf("note", audience, { ownerId: creatorId, named: readers });

export const noteChanged = (note: NoteRecord, before = note): Announcement =>
  inCampaign(note, {
    type: "content",
    id: note.noteId,
    revision: note.revision,
    to: anyOf(readersOf(before), readersOf(note)),
  });

const viewersOf = ({ audience, creatorId, grants }: TemplateRecord): Audience =>
  audienceOf("template", audience, { ownerId: creatorId, named: grants.map(({ userId }) => userId) });

export const templateChanged = (template: TemplateRecord, before = template): Announcement =>
  inCampaign(template, {
    type: "template",
    id: template.templateId,
    revision: template.revision,
    to: anyOf(viewersOf(before), viewersOf(template)),
  });

/** The GMs and who made a suggestion see it. */
export const proposalChanged = (proposal: ProposalRecord): Announcement =>
  inCampaign(proposal, {
    type: "proposal",
    id: proposal.proposalId,
    revision: proposal.revision,
    to: { gms: true, people: [proposal.submitterId] },
  });

/** A change of something that only the GMs of a campaign see. */
export const changedForGms = (
  campaign: OnCampaign,
  type: "invitation" | "image" | "scene" | "display",
  id: string,
  revision?: number,
): Announcement => inCampaign(campaign, { type, id, ...(revision !== undefined && { revision }), to: GMS });
