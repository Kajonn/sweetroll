import type { Roll } from "@sweetroll/contracts";
import { Stack } from "../design/Frame.tsx";
import type { Stories } from "../design/stories/story.ts";
import type { CharacterState, CharacterSync } from "../sync/character-sync.ts";
import type { SheetCommand } from "../sync/commands.ts";
import type { Queued } from "../sync/record.ts";
import { PLAY, roll, SheetHarness, testMight } from "../testing/sheet.tsx";
import Review from "./Review.tsx";
import { SheetNotices } from "./SheetNotices.tsx";
import { ActionOptions } from "./sheet/ActionOptions.tsx";
import { Picker } from "./sheet/Picker.tsx";
import { EntryDialog } from "./sheet/EntryDialog.tsx";
import LatestResult from "./sheet/LatestResult.tsx";
import { Play } from "./sheet/Play.tsx";

const nothing = () => {};
const slot = PLAY.view.sheets[0]?.sections[1]?.elements[0];
const gear = slot?.kind === "slot" ? slot : undefined;

const die = (value: number, more: Partial<Roll["dice"][number]> = {}): Roll["dice"][number] => ({
  id: String(value),
  sides: 6,
  value,
  kept: true,
  groupId: "pool",
  ...more,
});

const pushed = roll({
  total: 2,
  output: "Might: 2 successes",
  outcome: { id: "weak", label: "A success that costs you something" },
  details: [{ id: "margin", label: "Margin", value: 1 }],
  dice: [
    die(6, { success: true }),
    die(5, { faceLabel: "Storm", rerolledFrom: "1" }),
    die(1, { kept: false }),
    die(2, { symbols: { flame: 2, moon: 1 } }),
  ],
  bindings: [
    { scope: "fields", definitionId: "might", value: 2 },
    { scope: "inputs", definitionId: "edge", value: true },
  ],
  breakdown: {
    version: "1.0",
    rootId: "",
    terms: [],
    groups: [
      {
        id: "pool",
        label: "Trail dice",
        count: 4,
        sides: 6,
        operation: "countAtLeast",
        threshold: 5,
        total: 2,
        diceIds: ["6", "5", "1", "2"],
        modifiers: ["rerollOnce"],
      },
    ],
  } as unknown as Roll["breakdown"],
  push: {
    version: "1.0",
    rollId: "r1",
    rootRollId: "r0",
    parentRollId: "r0",
    attempt: 1,
    maxAttempts: 3,
  } as never,
});

const drawn = roll({
  total: 2,
  breakdown: {
    groups: [],
    cards: {
      deckId: "omens",
      deckLabel: "Omen deck",
      remaining: 1,
      drawn: [
        { id: "crow", label: "Crow", values: { text: "The crow shows the way over the frozen river." } },
        { id: "ford", label: "Ford", values: {} },
      ],
    },
  } as unknown as Roll["breakdown"],
});

const refused = (command: SheetCommand, reason: "changed" | "rejected", seen?: number): Queued => ({
  id: "q1",
  key: "k1",
  queuedAt: 0,
  command,
  ...(seen !== undefined && { seen }),
  refused: { reason, message: "Health has to be between 0 and 12." },
});

const Asked = ({ queued }: { queued: Queued }) => (
  <Review queued={queued} play={PLAY} open onRetry={nothing} onDiscard={nothing} onClose={nothing} />
);

const state = (over: Partial<CharacterState>): CharacterState => ({
  play: PLAY,
  sync: "saved",
  readOnly: undefined,
  waiting: [],
  review: undefined,
  problem: undefined,
  ...over,
});
const archived = {
  ...PLAY,
  playable: false,
  character: { ...PLAY.character, lifecycle: "archived" as const },
};

export default {
  title: "Character",
  stories: {
    Sheet: () => (
      <SheetHarness>
        <Play sheetId={undefined} result={undefined} />
      </SheetHarness>
    ),
    "To read only": () => (
      <SheetHarness over={{ editable: false }}>
        <Play sheetId={undefined} result={undefined} />
      </SheetHarness>
    ),
    Results: () => (
      <SheetHarness>
        <Stack>
          <LatestResult
            result={{ title: "Test Might", actionId: "test_might", roll: pushed }}
            onClose={nothing}
          />
          <LatestResult result={{ title: "Draw an omen", actionId: "draw", roll: drawn }} onClose={nothing} />
          <LatestResult
            result={{ title: "Lantern: Burn oil", actionId: "burn", said: "The lantern burns lower." }}
            onClose={nothing}
          />
        </Stack>
      </SheetHarness>
    ),
    Notices: () => (
      <Stack>
        {[
          { state: state({ readOnly: "elsewhere" }), connected: true },
          { state: state({ readOnly: "storage" }), connected: false },
          { state: state({ readOnly: "unsupported" }), connected: true },
          { state: state({ play: archived }), connected: true },
          { state: state({}), connected: false },
        ].map((of, place) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the list never changes.
          <SheetNotices key={place} {...of} sync={{} as CharacterSync} />
        ))}
      </Stack>
    ),
    "Choices before a roll": () => (
      <SheetHarness>
        <ActionOptions action={testMight} onClose={nothing} />
      </SheetHarness>
    ),
    "What can be added": () => (
      <SheetHarness>{gear && <Picker slot={gear} open onClose={nothing} />}</SheetHarness>
    ),
    "An item": () => (
      <SheetHarness>
        <EntryDialog
          entry={gear?.entries[0]}
          definition={{
            kind: "item",
            fields: [
              { kind: "integer", id: "reach", label: "Reach", min: 0, max: 9 },
              { kind: "boolean", id: "drawn", label: "Drawn" },
              { kind: "resource", id: "charge", label: "Charge" },
            ],
          }}
          onClose={nothing}
        />
      </SheetHarness>
    ),
    "Changed elsewhere": () => (
      <Asked queued={refused({ kind: "adjustResource", resourceId: "health", delta: -3 }, "changed", 12)} />
    ),
    "Refused by the rules": () => (
      <Asked queued={refused({ kind: "setResource", resourceId: "health", current: 40 }, "rejected", 12)} />
    ),
  },
} satisfies Stories;
