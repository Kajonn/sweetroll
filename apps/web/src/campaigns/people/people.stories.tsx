import type { InvitationPage } from "@sweetroll/contracts";
import type { Stories } from "../../design/stories/story.ts";
import { AS_PLAYER, CampaignHarness } from "../../testing/campaign.tsx";
import Invitations from "./Invitations.tsx";
import Members from "./Members.tsx";

type Invitation = InvitationPage["invitations"][number];
const invitation = (invitationId: string, more: Partial<Invitation> = {}): Invitation => ({
  invitationId,
  intendedRole: "player",
  status: "pending",
  expiresAt: "2999-06-09T18:30:00.000Z",
  invitationRevision: 1,
  issuedBy: "sanna",
  createdAt: "2026-06-02T12:00:00.000Z",
  ...more,
});
const answers = {
  "GET /campaigns/{campaignId}/invitations": {
    invitations: [
      invitation("a", { intendedRole: "co_gm" }),
      invitation("b", { issuedBy: "ilse" }),
      invitation("c", { status: "accepted" }),
      invitation("d", { expiresAt: "2020-06-09T18:30:00.000Z", issuedBy: "gone" }),
    ],
    nextCursor: null,
  },
};

export default {
  title: "People of a campaign",
  stories: {
    "Members for who runs it": () => (
      <CampaignHarness>
        <Members />
      </CampaignHarness>
    ),
    "Members for a player": () => (
      <CampaignHarness overview={AS_PLAYER}>
        <Members />
      </CampaignHarness>
    ),
    Invitations: () => (
      <CampaignHarness answers={answers}>
        <Invitations />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
