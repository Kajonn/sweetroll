import type {
  CampaignActivity,
  CampaignCharacterPage,
  CampaignOverview,
  CampaignTemplate,
  CharacterPlay,
  ContentSummary,
  Proposal,
} from "@sweetroll/contracts";
import type { ReactNode } from "react";
import { CampaignProvider } from "../campaigns/CampaignContext.ts";
import { isGm } from "../campaigns/people.ts";
import { type Answers, Harness } from "./harness.tsx";
import { PLAY, roll } from "./sheet.tsx";

// A campaign for stories and tests of its screens, with names that are long
// where people may make them long.

const NOW = "2026-06-02T12:00:00.000Z";
type Person = CampaignOverview["people"][number];
const person = (userId: string, name: string | null, role: Person["role"]): Person => ({
  userId,
  name,
  role,
  generation: 1,
});

/** The campaign as one of its GMs sees it. */
export const OVERVIEW: CampaignOverview = {
  campaign: {
    campaignId: "g1",
    ownerId: "sanna",
    systemVersionId: "v1",
    title: "The Ninth Gate at the End of the Northern Road",
    description: "Every second Thursday at Sanna's place. Bring a pencil and something warm.",
    status: "active",
    revision: 7,
    accessRevision: 3,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  },
  you: { userId: "sanna", role: "owner", generation: 1 },
  rules: PLAY.rules,
  people: [
    person("sanna", "Sanna", "owner"),
    person("ilse", "Ilse of the Evening Table", "co_gm"),
    person("mika", "Mika", "player"),
    person("mika2", "Mika", "player"),
    person("noor", "Noor", "player"),
    person("sam", null, "player"),
  ],
  offered: [],
  items: 7,
  proposals: 2,
  prepared: {
    characters: 15,
    played: 4,
    notes: 23,
    sharedNotes: 9,
    scenes: 4,
    shownSceneId: "mill",
    latestSceneId: "mill",
    displays: 1,
    invitations: 1,
    invitationsUntil: "2026-06-05T12:00:00.000Z",
  },
};

/** The same campaign for someone who plays in it. */
export const AS_PLAYER: CampaignOverview = {
  ...OVERVIEW,
  you: { userId: "mika", role: "player", generation: 1 },
  proposals: 1,
  prepared: null,
};

/** A character of the campaign, played by the people that are named. */
export const played = (name: string, controllers: readonly string[] = [], entityLabel = "Hero") =>
  ({
    ...PLAY,
    character: {
      ...PLAY.character,
      characterId: name,
      name,
      campaign: {
        campaignId: "g1",
        controllers,
        placementGeneration: 1,
        returnOwnerId: null,
      },
    },
    view: { ...PLAY.view, entityLabel },
  }) as CharacterPlay;

/** A character as the list of a campaign has it. */
export const listed = (name: string, more: Partial<Listed> = {}): Listed => ({
  characterId: name,
  campaignId: "g1",
  name,
  entityDefinitionId: "hero",
  systemVersionId: OVERVIEW.campaign.systemVersionId,
  revision: 1,
  lifecycle: "active",
  placementGeneration: 1,
  controllers: [],
  broughtBy: null,
  offeredTo: [],
  portraitFileId: null,
  updatedAt: NOW,
  ...more,
});
type Listed = CampaignCharacterPage["characters"][number];

export const note = (title: string, more: Partial<ContentSummary> = {}): ContentSummary => ({
  contentId: title || "untitled",
  campaignId: "g1",
  creatorId: "sanna",
  title,
  tags: [],
  audience: "gm_only",
  status: "active",
  revision: 1,
  accessRevision: 1,
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});

/** Something that is only in this campaign. */
export const item = (name: string, more: Partial<CampaignTemplate> = {}): CampaignTemplate => ({
  templateId: name,
  campaignId: "g1",
  creatorId: "sanna",
  kind: "item",
  audience: "all_players",
  grants: [],
  status: "active",
  revision: 1,
  contentRevision: 1,
  content: { name },
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});

/** What a player wants in the campaign, as a GM reads it. */
export const proposal = (name: string, more: Partial<Proposal> = {}): Proposal => ({
  proposalId: name,
  campaignId: "g1",
  submitterId: "mika",
  kind: "item",
  content: { name, description: "Warm, and it smells. Nobody sits next to you.", defaultQuantity: 1 },
  status: "pending",
  revision: 1,
  image: null,
  imageRevision: 0,
  createdAt: NOW,
  updatedAt: NOW,
  decision: null,
  approvedTemplateId: null,
  eligibility: { canApprove: true, reason: null },
  ...more,
});

const LONG_TEXT =
  "It burns without oil, and whoever carries it is seen by the drowned of the river, by day and by night.";
const ITEMS = [
  item("The ninth lantern of the northern river wardens", {
    content: { name: "The ninth lantern of the northern river wardens", description: LONG_TEXT },
  }),
  item("Frost on the inside of the window", { kind: "spell", audience: "gm_only" }),
  item("Mika's inheritance", { audience: "selected_players", grants: [{ userId: "mika", generation: 1 }] }),
];

type TableEvent = CampaignActivity["events"][number];
export const tableEvent = (eventId: string, more: Partial<TableEvent> = {}): TableEvent => ({
  eventId,
  kind: "roll_executed",
  actorId: "mika",
  actorName: "Mika",
  sourceContentId: null,
  noteTitle: null,
  sourceRollId: eventId,
  roll: roll({ total: 14, output: "Strike: 14", outcome: { id: "s", label: "Strong success" } as never }),
  character: { characterId: "Rowan", name: "Rowan" },
  action: { name: "Strike", item: { entryId: "e1", name: "Ash spear of the northern river wardens" } },
  requestId: "r",
  occurredAt: NOW,
  ...more,
});

const ANSWERS: Answers = {
  "GET /campaigns/{campaignId}/overview": OVERVIEW,
  "GET /campaigns/{campaignId}/session": {
    characters: [
      played("Rowan", ["mika"]),
      played("Bramble of the Lower Marshes and the Hollow Hills", ["mika2", "noor"]),
      played("Marsh hound", [], "Creature"),
    ],
    decks: PLAY.decks,
    nextCursor: null,
  },
  "GET /campaigns/{campaignId}/characters": {
    characters: [
      listed("Rowan", { controllers: ["mika"], broughtBy: "mika" }),
      listed("Bramble of the Lower Marshes and the Hollow Hills", { controllers: ["mika2", "noor"] }),
      listed("Marsh hound", { entityDefinitionId: "creature" }),
      listed("Old Hedda", { offeredTo: ["mika", "noor"] }),
      listed("The first miller", { lifecycle: "archived" }),
    ],
    nextCursor: null,
  },
  "GET /campaigns/{campaignId}/creation-options": {
    entities: [
      { id: "hero", label: "Hero", kind: "playable", presets: [{ id: "scout", label: "A scout" }] },
      { id: "creature", label: "Creature", kind: "npc" },
    ],
  },
  "GET /characters": {
    characters: [
      {
        ...PLAY.character,
        characterId: "ash",
        name: "Ash",
        systemVersionId: OVERVIEW.campaign.systemVersionId,
      },
      { ...PLAY.character, characterId: "o", name: "Someone else", systemVersionId: "another" },
    ],
    nextCursor: null,
  },
  "GET /campaigns/{campaignId}/activity": {
    events: [tableEvent("a1"), tableEvent("a2", { character: null, action: null })],
    nextCursor: null,
  },
  "GET /campaigns/{campaignId}/content": {
    content: [
      note("What sleeps below the ninth gate and why nobody speaks of it", { tags: ["secrets", "gate"] }),
      note("The miller's letter", { audience: "all_players", tags: ["handout"] }),
      note("Mika's debt", { audience: "selected_players" }),
      note(""),
    ],
    nextCursor: null,
  },
  "GET /campaigns/{campaignId}/item-templates": { templates: ITEMS, nextCursor: null },
  "POST /campaigns/{campaignId}/item-template-preview": { templates: ITEMS.slice(0, 1), nextCursor: null },
  "GET /campaigns/{campaignId}/item-templates/bases": {
    templates: [
      {
        id: "blade",
        label: "Blade",
        kind: "item",
        fields: [
          { kind: "integer", id: "weight", label: "Weight", default: 1, min: 0, max: 9 },
          { kind: "text", id: "edge", label: "Edge", default: "Dull" },
          { kind: "boolean", id: "two_hands", label: "Needs two hands", default: true },
        ],
        grantedActions: [],
      },
      { id: "rope", label: "Rope", kind: "item", fields: [], grantedActions: [] },
    ],
  },
  "GET /campaigns/{campaignId}/item-proposals": {
    proposals: [
      proposal("Eel cloak from the lower marshes, with a hood of otter fur"),
      proposal("Stone soup", { status: "approved", submitterId: "noor" }),
      proposal("A second sun", { kind: "spell", status: "rejected" }),
    ],
    nextCursor: null,
  },
};

/** A screen of a campaign, for whoever the overview says. */
export function CampaignHarness({
  overview = OVERVIEW,
  answers = {},
  connected = true,
  children,
}: {
  overview?: CampaignOverview;
  answers?: Answers;
  connected?: boolean;
  children: ReactNode;
}) {
  const { campaign, you } = overview;
  return (
    <Harness answers={{ ...ANSWERS, ...answers }}>
      <CampaignProvider
        value={{
          campaignId: campaign.campaignId,
          home: `/campaigns/${campaign.campaignId}`,
          overview,
          gm: isGm(you),
          open: campaign.status === "active",
          connected,
          ready: true,
          listen,
        }}
      >
        {children}
      </CampaignProvider>
    </Harness>
  );
}

const listen = () => () => {};
