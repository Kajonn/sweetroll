import type { Stories } from "../../design/stories/story.ts";
import { AS_PLAYER, CampaignHarness, listed } from "../../testing/campaign.tsx";
import { BringIn } from "./BringIn.tsx";
import Characters from "./Characters.tsx";
import { NewCharacter } from "./NewCharacter.tsx";
import { WhoPlays } from "./WhoPlays.tsx";

export default {
  title: "Campaign characters",
  stories: {
    "Everyone in the campaign": () => (
      <CampaignHarness>
        <Characters />
      </CampaignHarness>
    ),
    "Who plays it": () => (
      <CampaignHarness>
        <WhoPlays
          character={listed("Old Hedda", {
            controllers: ["mika"],
            broughtBy: "mika",
            offeredTo: ["noor"],
          })}
          onClose={() => {}}
        />
      </CampaignHarness>
    ),
    "A new one": () => (
      <CampaignHarness>
        <NewCharacter />
      </CampaignHarness>
    ),
    "Bringing in one's own": () => (
      <CampaignHarness overview={AS_PLAYER}>
        <BringIn />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
