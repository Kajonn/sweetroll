import type { CampaignTemplate, Proposal } from "@sweetroll/contracts";
import type { Stories } from "../../design/stories/story.ts";
import { AS_PLAYER, CampaignHarness, item, proposal } from "../../testing/campaign.tsx";
import { ItemForm } from "./ItemForm.tsx";
import Items, { SeeItemsAs } from "./Items.tsx";
import { ItemScreen, NewItem } from "./ItemScreen.tsx";
import Proposals from "./Proposals.tsx";
import { NewProposal, ProposalScreen } from "./ProposalScreen.tsx";

const LANTERN: CampaignTemplate = item("The ninth lantern of the northern river wardens", {
  audience: "selected_players",
  grants: [
    { userId: "mika", generation: 1 },
    { userId: "noor", generation: 1 },
  ],
  content: {
    name: "The ninth lantern of the northern river wardens",
    description: "It burns without oil.\n\nWhoever carries it is seen by the drowned.",
    notes: "The miller has the other eight.",
    defaultQuantity: 20,
    defaultValues: { weight: 3 },
    base: { versionId: "v1", packageChecksum: "sha256:0", templateId: "blade" },
  },
});
const ONE = { "GET /campaigns/{campaignId}/item-templates/{templateId}": LANTERN };
const asked = (more: Partial<Proposal>) => ({
  "GET /campaigns/{campaignId}/item-proposals/{proposalId}": proposal(
    "Eel cloak from the lower marshes",
    more,
  ),
});
const nothing = () => {};

export default {
  title: "Campaign items",
  stories: {
    "Every item": () => (
      <CampaignHarness>
        <Items />
      </CampaignHarness>
    ),
    "Every item for a player": () => (
      <CampaignHarness overview={AS_PLAYER}>
        <Items />
      </CampaignHarness>
    ),
    "One item": () => (
      <CampaignHarness answers={ONE}>
        <ItemScreen templateId="t1" />
      </CampaignHarness>
    ),
    "One item that is archived": () => (
      <CampaignHarness
        answers={{
          "GET /campaigns/{campaignId}/item-templates/{templateId}": { ...LANTERN, status: "archived" },
        }}
      >
        <ItemScreen templateId="t1" />
      </CampaignHarness>
    ),
    "A new item": () => (
      <CampaignHarness>
        <NewItem />
      </CampaignHarness>
    ),
    "Changing an item": () => (
      <CampaignHarness>
        <ItemForm item={LANTERN} onSaved={nothing} onCancel={nothing} />
      </CampaignHarness>
    ),
    "What a player sees of the items": () => (
      <CampaignHarness>
        <SeeItemsAs />
      </CampaignHarness>
    ),
    "Proposals for a GM": () => (
      <CampaignHarness>
        <Proposals />
      </CampaignHarness>
    ),
    "Proposals of a player": () => (
      <CampaignHarness overview={AS_PLAYER}>
        <Proposals />
      </CampaignHarness>
    ),
    "A new proposal": () => (
      <CampaignHarness overview={AS_PLAYER}>
        <NewProposal />
      </CampaignHarness>
    ),
    "A proposal to decide about": () => (
      <CampaignHarness answers={asked({})}>
        <ProposalScreen proposalId="p1" />
      </CampaignHarness>
    ),
    "A proposal of someone who left": () => (
      <CampaignHarness answers={asked({ eligibility: { canApprove: false, reason: "submitter_inactive" } })}>
        <ProposalScreen proposalId="p1" />
      </CampaignHarness>
    ),
    "A proposal that was rejected": () => (
      <CampaignHarness
        overview={AS_PLAYER}
        answers={asked({
          status: "rejected",
          decision: {
            actorId: "sanna",
            decidedAt: "2026-06-02T12:00:00.000Z",
            reason: "There are no eels this far north.",
          },
        })}
      >
        <ProposalScreen proposalId="p1" />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
