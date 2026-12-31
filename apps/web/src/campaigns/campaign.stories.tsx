import type { CampaignPage } from "@sweetroll/contracts";
import type { Stories } from "../design/stories/story.ts";
import { AS_PLAYER, CampaignHarness, OVERVIEW, played, tableEvent } from "../testing/campaign.tsx";
import { Harness } from "../testing/harness.tsx";
import { PLAY } from "../testing/sheet.tsx";
import Activity from "./Activity.tsx";
import Join from "./Join.tsx";
import Library from "./Library.tsx";
import Player from "./Player.tsx";
import Prepare from "./Prepare.tsx";
import Session from "./session/Session.tsx";

const campaign = (
  title: string,
  role: CampaignPage["campaigns"][number]["role"],
  characters: readonly string[] = [],
) => ({
  campaignId: title,
  title,
  status: "active",
  revision: 1,
  role,
  ownerName: "Sanna",
  systemName: "The Winter Trail and Its Many Lanterns",
  characters,
  updatedAt: "2026-06-02T12:00:00.000Z",
});

const LONG_TITLE = "What sleeps below the ninth gate and why nobody speaks of it";
/** Something that was no roll. */
function happened(eventId: string, more: Parameters<typeof tableEvent>[1]) {
  const { roll: _, ...event } = tableEvent(eventId, { sourceRollId: null, character: null, action: null });
  return { ...event, ...more };
}

export default {
  title: "Campaign",
  stories: {
    "Run and played": () => (
      <Harness
        answers={{
          "GET /campaigns": {
            campaigns: [
              campaign("The Ninth Gate at the End of the Northern Road", "owner"),
              campaign("Salt and Smoke", "co_gm"),
              campaign("Long Nights", "player", [
                "Rowan",
                "Bramble of the Lower Marshes and the Hollow Hills",
              ]),
            ],
            nextCursor: null,
          },
        }}
      >
        <Library />
      </Harness>
    ),
    "No campaign yet": () => (
      <Harness answers={{ "GET /campaigns": { campaigns: [], nextCursor: null } }}>
        <Library />
      </Harness>
    ),
    "An invitation without its link": () => (
      <Harness answers={{}}>
        <Join />
      </Harness>
    ),
    Session: () => (
      <CampaignHarness>
        <Session />
      </CampaignHarness>
    ),
    "Session without anyone": () => (
      <CampaignHarness
        overview={{ ...OVERVIEW, people: OVERVIEW.people.slice(0, 1) }}
        answers={{
          "GET /campaigns/{campaignId}/session": { characters: [], decks: [], nextCursor: null },
          "GET /campaigns/{campaignId}/activity": { events: [], nextCursor: null },
          "GET /campaigns/{campaignId}/content": { content: [], nextCursor: null },
        }}
      >
        <Session />
      </CampaignHarness>
    ),
    "Session of an archived campaign without a connection": () => (
      <CampaignHarness
        overview={{ ...OVERVIEW, campaign: { ...OVERVIEW.campaign, status: "archived" } }}
        connected={false}
        answers={{
          "GET /campaigns/{campaignId}/session": {
            characters: [{ ...played("Rowan", ["mika"]), playable: false }],
            decks: PLAY.decks,
            nextCursor: null,
          },
        }}
      >
        <Session />
      </CampaignHarness>
    ),
    Prepare: () => (
      <CampaignHarness>
        <Prepare />
      </CampaignHarness>
    ),
    Activity: () => (
      <CampaignHarness
        answers={{
          "GET /campaigns/{campaignId}/activity": {
            events: [
              tableEvent("a1"),
              happened("a2", { kind: "content_updated", sourceContentId: "n1", noteTitle: LONG_TITLE }),
              happened("a3", { kind: "template_create", actorName: "Someone who left", actorId: "gone" }),
              happened("a4", { kind: "extension_added" }),
            ],
            nextCursor: "more",
          },
        }}
      >
        <Activity />
      </CampaignHarness>
    ),
    "No activity yet": () => (
      <CampaignHarness answers={{ "GET /campaigns/{campaignId}/activity": { events: [], nextCursor: null } }}>
        <Activity />
      </CampaignHarness>
    ),
    "The campaign of a player": () => (
      <CampaignHarness
        overview={{
          ...AS_PLAYER,
          offered: [{ characterId: "c9", name: "Old Hedda of the Mill", revision: 2 } as never],
        }}
        answers={{
          "GET /campaigns/{campaignId}/session": {
            characters: [played("Rowan", ["mika"])],
            decks: PLAY.decks,
            nextCursor: null,
          },
        }}
      >
        <Player />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
