import type { Content } from "@sweetroll/contracts";
import type { Stories } from "../../design/stories/story.ts";
import { AS_PLAYER, CampaignHarness, note } from "../../testing/campaign.tsx";
import { NewNote, NoteScreen } from "./NoteScreen.tsx";
import Notes from "./Notes.tsx";
import { SeeAs } from "./SeeAs.tsx";

const LETTER: Content = {
  ...note("The miller's letter to the wardens of the northern river", {
    audience: "selected_players",
    creatorId: "ilse",
    tags: ["handout", "the mill"],
  }),
  body: "The wheel has not turned since the frost.\n\nIf you read this, do not come by the road. Follow the water, and count the lanterns: there should be nine.",
  deletedAt: null,
  grantedUserIds: ["mika", "noor"],
};
const answers = { "GET /content/{contentId}": LETTER };

export default {
  title: "Campaign notes",
  stories: {
    "Everything written": () => (
      <CampaignHarness>
        <Notes />
      </CampaignHarness>
    ),
    "One note": () => (
      <CampaignHarness answers={answers}>
        <NoteScreen contentId="n1" />
      </CampaignHarness>
    ),
    "One note as a player reads it": () => (
      <CampaignHarness
        overview={AS_PLAYER}
        // Who else reads it is not for players to know.
        answers={{ "GET /content/{contentId}": { ...LETTER, grantedUserIds: undefined } }}
      >
        <NoteScreen contentId="n1" />
      </CampaignHarness>
    ),
    "A new note": () => (
      <CampaignHarness>
        <NewNote />
      </CampaignHarness>
    ),
    "What a player sees": () => (
      <CampaignHarness
        answers={{
          "POST /campaigns/{campaignId}/content-preview": { content: [LETTER, note("House rules")] },
        }}
      >
        <SeeAs />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
