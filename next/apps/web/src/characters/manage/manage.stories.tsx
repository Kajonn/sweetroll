import type { CompositionOptions, VersionChoice } from "@sweetroll/contracts";
import type { ReactNode } from "react";
import type { Stories } from "../../design/stories/story.ts";
import PictureForm from "../../pictures/PictureForm.tsx";
import { PLAY, roll, SheetHarness } from "../../testing/sheet.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { ActivityList } from "../ActivityList.tsx";
import type { ActivityEvent } from "../activity.ts";
import { History } from "./History.tsx";
import { Manage } from "./Manage.tsx";
import { Report } from "../../composition/Report.tsx";
import { Rules } from "./Rules.tsx";
import { RulesTexts } from "./RulesTexts.tsx";

const nothing = () => {};

const version = (semanticVersion: string, releaseNotes = ""): VersionChoice => ({
  versionId: semanticVersion,
  systemId: "s1",
  semanticVersion,
  releaseNotes,
  createdAt: "2026-06-02T12:00:00.000Z",
});
const options: CompositionOptions = {
  current: {
    systemVersion: version("1.2.0"),
    extensions: [
      { extensionId: "x1", name: "Deep Snow", version: version("1.0.0"), upgrades: [version("1.1.0")] },
    ],
  },
  revertTo: { systemVersion: version("1.2.0"), extensions: [] },
  systemUpgrades: [version("1.3.0", "Adds omens."), version("1.2.1")],
  available: [
    { extensionId: "x2", name: "Lanterns and the Long Nights", version: version("2.0.0"), upgrades: [] },
  ],
};

let count = 0;
const event = (kind: string, payload: object, more: Partial<ActivityEvent> = {}): ActivityEvent => ({
  eventId: `a${++count}`,
  kind,
  characterRevision: 1,
  rollId: null,
  payload: payload as ActivityEvent["payload"],
  requestId: "r",
  occurredAt: "2026-06-02T12:00:00.000Z",
  ...more,
});
const events = [
  event("character_action_executed", { actionId: "test_might" }, { rollId: "r1", roll: roll({ total: 7 }) }),
  event("character_resource_adjusted", { resourceId: "health", delta: -3 }),
  event("entry_added", { entryId: "e1", name: "Ash spear of the northern river wardens" }),
  event("character_field_set", { fieldId: "weight" }),
  event("character_created", {}),
];

const answers = {
  "GET /characters/{characterId}/composition-options": options,
  "GET /characters/{characterId}/reference-data": {
    datasets: ["Paths", "Gear", "Weather", "Omens and what they mean"].map((label) => ({
      datasetId: label,
      label,
      records: 2,
    })),
  },
  "GET /characters/{characterId}/reference-data/{datasetId}": {
    dataset: {
      datasetId: "Paths",
      label: "Paths",
      records: Array.from({ length: 52 }, (_, place) => ({
        id: `p${place}`,
        label: `Path ${place + 1}`,
        values: { max_load: place, says: "It leads over the frozen river.\n\nNobody walks it twice." },
      })),
    },
  },
  "GET /characters/{characterId}/activity": { events, nextCursor: "more" },
} as const;

const home = {
  ...PLAY,
  campaignName: null,
  character: { ...PLAY.character, campaign: null },
};

const At = ({ play = home, children }: { play?: typeof PLAY; children: ReactNode }) => (
  <SheetHarness over={{ play }} answers={answers}>
    {children}
  </SheetHarness>
);
const archived = {
  ...home,
  playable: false,
  character: { ...home.character, lifecycle: "archived" as const },
};
const Form = ({ error }: { error?: Error }) => (
  <Dialog title="Picture of Rowan" open onClose={nothing}>
    <PictureForm
      about="Rowan"
      busy={false}
      error={error}
      onSave={nothing}
      onRemove={nothing}
      onCancel={nothing}
    />
  </Dialog>
);

const report = {
  ok: true,
  direction: "upgrade" as const,
  fromVersionId: "a",
  toVersionId: "b",
  packageFindings: [{ code: "x", path: "", message: "", affectsCharacter: false }],
  blockers: [],
  addedFields: ["max_load"],
  droppedFields: ["might"],
  changedEntries: [
    {
      entryId: "e1",
      templateId: "spear",
      updatedFields: ["reach"],
      keptFields: ["harm"],
      addedFields: ["weight"],
      droppedFields: ["drawn"],
      imageUpdated: true,
    },
  ],
  validations: [],
};

export default {
  title: "Manage a character",
  stories: {
    "Outside a campaign": () => (
      <At>
        <Manage />
      </At>
    ),
    "In a campaign": () => (
      <At play={{ ...PLAY, rights: { manage: false, own: false } }}>
        <Manage />
      </At>
    ),
    Archived: () => (
      <At play={archived}>
        <Manage />
      </At>
    ),
    Activity: () => (
      <At>
        <History />
      </At>
    ),
    "Activity of several": () => (
      <ActivityList
        label="Changes and rolls"
        events={events}
        about={() => "Rowan"}
        open={() => undefined}
        earlier={{ more: true, busy: true, read: nothing }}
      />
    ),
    Rules: () => (
      <At>
        <Rules />
      </At>
    ),
    "What other rules change": () => <Report report={report} view={PLAY.view} />,
    "Rules that do not fit": () => (
      <Report
        report={{
          ...report,
          ok: false,
          blockers: [{ code: "x", message: "The path of this hero is gone." }],
        }}
        view={PLAY.view}
      />
    ),
    "Rules texts": () => (
      <At>
        <RulesTexts />
      </At>
    ),
    "A new picture": () => <Form />,
    "A picture that failed": () => <Form error={new Error("no")} />,
  },
} satisfies Stories;
