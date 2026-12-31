import type { CampaignCompositionCheck } from "@sweetroll/contracts";
import { Section } from "../../design/Surface.tsx";
import type { Stories } from "../../design/stories/story.ts";
import { CampaignHarness, OVERVIEW } from "../../testing/campaign.tsx";
import Rules, { Everyone } from "./Rules.tsx";
import Settings from "./Settings.tsx";

const version = (versionId: string) => ({
  versionId,
  systemId: "s",
  semanticVersion: versionId,
  releaseNotes: "Strike rolls one die more.",
  createdAt: "2026-06-02T12:00:00.000Z",
});
const answers = {
  "GET /campaigns/{campaignId}/composition-options": {
    current: {
      systemVersion: version("1.0.0"),
      extensions: [{ extensionId: "x", name: "Deep Snow", version: version("1.2.0"), upgrades: [] }],
    },
    revertTo: { systemVersion: version("0.9.0"), extensions: [] },
    systemUpgrades: [version("1.1.0")],
    available: [],
  },
};

const report = (more: object = {}) => ({
  ok: true,
  direction: "upgrade",
  fromVersionId: "a",
  toVersionId: "b",
  packageFindings: [],
  blockers: [],
  addedFields: [],
  droppedFields: [],
  changedEntries: [],
  validations: [],
  ...more,
});
const check = (more: object) =>
  ({
    characters: [
      { characterId: "1", name: "Rowan", ok: true, report: report({ addedFields: ["max_load"] }) },
      { characterId: "2", name: "Marsh hound", ok: true, report: report() },
    ],
    templates: [],
    ok: true,
    ...more,
  }) as unknown as CampaignCompositionCheck;
const BLOCKED = check({
  ok: false,
  characters: [
    {
      characterId: "3",
      name: "Bramble of the Lower Marshes and the Hollow Hills",
      ok: false,
      report: report({ ok: false, blockers: [{ code: "x", message: "Ice axe is not in these rules." }] }),
    },
  ],
  templates: [
    {
      templateId: "4",
      name: "The miller's lantern",
      ok: false,
      blockers: [{ code: "x", message: "It is made from Lantern, which is not in these rules." }],
    },
  ],
});

export default {
  title: "Campaign settings",
  stories: {
    "Rules and extensions": () => (
      <CampaignHarness answers={answers}>
        <Rules />
      </CampaignHarness>
    ),
    "A change that everyone fits": () => (
      <Section title="Move to Winter Trail 1.1.0">
        <Everyone of={check({})} />
      </Section>
    ),
    "A change that someone does not fit": () => (
      <Section title="Move to Winter Trail 2.0.0">
        <Everyone of={BLOCKED} />
      </Section>
    ),
    Settings: () => (
      <CampaignHarness>
        <Settings />
      </CampaignHarness>
    ),
    "Settings of an archived campaign": () => (
      <CampaignHarness overview={{ ...OVERVIEW, campaign: { ...OVERVIEW.campaign, status: "archived" } }}>
        <Settings />
      </CampaignHarness>
    ),
  },
} satisfies Stories;
