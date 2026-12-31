import type { Stories } from "../../design/stories/story.ts";
import { CampaignHarness, OVERVIEW } from "../../testing/campaign.tsx";
import Displays from "./Displays.tsx";
import FogTools from "./FogTools.tsx";
import type { FogDraft } from "./fog-draft.ts";
import RevealAll from "./RevealAll.tsx";
import Scenes from "./Scenes.tsx";
import TokenForm from "./TokenForm.tsx";
import TokenTools from "./TokenTools.tsx";

// The screens with pictures in them are looked at with a server, by the journeys.

const nothing = () => {};
const EMPTY = {
  ...OVERVIEW,
  prepared: OVERVIEW.prepared && { ...OVERVIEW.prepared, shownSceneId: null, displays: 0 },
};
const display = (displayId: string, createdAt: string, revokedAt: string | null = null) => ({
  displayId,
  createdAt,
  revokedAt,
});
const draft = (count: number, room = 500): FogDraft => ({
  strokes: Array.from({ length: count }, () => [{ x: 0.5, y: 0.5, r: 0.1 }]),
  reach: 8,
  setReach: nothing,
  brush: 0.08,
  room,
  add: nothing,
  undo: nothing,
  clear: nothing,
  send: nothing,
});
const token = (label: string, seen: "seen" | "covered" | "gms") => ({
  tokenId: label,
  label,
  seen,
  x: 0.5,
  y: 0.5,
  size: 0.1,
  visible: seen !== "gms",
  imageFileId: null,
});
const TOKENS = [
  token("Rowan the Grey, warden of the northern pass", "seen"),
  token("Goblin 2", "covered"),
  token("Trap", "gms"),
];
const tools = {
  tokens: TOKENS,
  chosen: undefined,
  onChoose: nothing,
  placing: undefined,
  onSize: nothing,
  onStopPlacing: nothing,
  onPlace: nothing,
  onStep: nothing,
  onRemove: nothing,
  disabled: false,
};

export default {
  title: "Scenes of a campaign",
  stories: {
    "None yet": () => (
      <CampaignHarness
        overview={EMPTY}
        answers={{ "GET /campaigns/{campaignId}/scenes": { scenes: [], nextCursor: null } }}
      >
        <Scenes />
      </CampaignHarness>
    ),
    Displays: () => (
      <CampaignHarness
        overview={EMPTY}
        answers={{
          "GET /campaigns/{campaignId}/display-credentials": {
            displays: [
              display("d1", "2026-06-02T12:00:00.000Z"),
              display("d2", "2026-06-01T09:30:00.000Z"),
              display("d3", "2026-05-01T09:30:00.000Z", "2026-05-02T09:30:00.000Z"),
            ],
          },
        }}
      >
        <Displays />
      </CampaignHarness>
    ),
    "Fog tools before anything is painted": () => <FogTools draft={draft(0)} disabled={false} busy={false} />,
    "Fog tools when no more fits": () => <FogTools draft={draft(3, 0)} disabled={false} busy={false} />,
    Tokens: () => <TokenTools {...tools} chosen={TOKENS[0]?.tokenId} />,
    "No tokens": () => <TokenTools {...tools} tokens={[]} />,
    "Placing a token": () => (
      <TokenTools
        {...tools}
        placing={{
          label: "Rowan the Grey, warden of the northern pass",
          visible: true,
          imageFileId: null,
          size: 0.1,
        }}
      />
    ),
    "A new token": () => (
      <CampaignHarness answers={{ "GET /campaigns/{campaignId}/images": { images: [], nextCursor: null } }}>
        <TokenForm open onClose={nothing} onReady={nothing} />
      </CampaignHarness>
    ),
    "Before everything is revealed": () => (
      <RevealAll open busy={false} onClose={nothing} onReveal={nothing} />
    ),
  },
} satisfies Stories;
