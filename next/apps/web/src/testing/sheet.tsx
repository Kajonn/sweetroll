import type { CharacterPlay, Roll } from "@sweetroll/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { Call } from "../api/call.ts";
import { CallProvider, createQueryClient } from "../api/client.ts";
import { type Sheet, SheetProvider } from "../characters/sheet/SheetContext.ts";
import type { SlotElement } from "../sync/subject.ts";
import { StoreProvider } from "../sync/SyncContext.ts";

// A character for stories and tests of single parts, with names and numbers
// that are long where a system may make them long.

type View = CharacterPlay["view"];
type Element = View["sheets"][number]["sections"][number]["elements"][number];
type Field = Extract<Element, { kind: "field" }>;

export const field = (
  fieldId: string,
  label: string,
  fieldKind: Field["fieldKind"],
  value: Field["value"],
  more: Partial<Field> = {},
): Field => ({
  kind: "field",
  id: `show_${fieldId}`,
  fieldId,
  label,
  fieldKind,
  value,
  editable: fieldKind !== "computed",
  constraints: {},
  validations: [],
  ...more,
});

export const action = (
  actionId: string,
  label: string,
  more: Partial<Extract<Element, { kind: "action" }>> = {},
): Extract<Element, { kind: "action" }> => ({
  kind: "action",
  id: `use_${actionId}${more.entryId ?? ""}`,
  actionId,
  label,
  actionKind: "roll",
  inputs: [],
  validations: [],
  ...more,
});

const warning = (id: string, message: string, severity: "warning" | "error" = "warning") => ({
  validationId: id,
  severity,
  message,
  targetDefinitionId: id,
});

export const testMight = action("test_might", "Test Might", {
  target: { entityId: "hero", optional: true },
  inputs: [
    { id: "edge", label: "Edge", valueType: "boolean", required: false, default: false },
    { id: "bonus", label: "Bonus", valueType: "integer", required: false, default: 0 },
  ],
});

const entries: SlotElement["entries"] = [
  {
    entryId: "e1",
    templateId: "spear",
    label: "Ash spear of the northern river wardens",
    values: { reach: 2, drawn: true },
    derived: [{ id: "harm", label: "Harm", value: 6 }],
    quantity: 1,
  },
  { entryId: "e2", templateId: null, label: "Lucky button", values: { name: "Lucky button" }, quantity: 3 },
];

export const PLAY = {
  character: {
    characterId: "c1",
    name: "Rowan",
    revision: 4,
    lifecycle: "active",
    campaign: { campaignId: "g1", controllers: [], placementGeneration: 1, returnOwnerId: null },
    systemVersionId: "v1",
    extensions: [{ extensionId: "x1", versionId: "v2" }],
  },
  view: {
    entityLabel: "Hero",
    sheets: [
      {
        id: "main",
        label: "Hero",
        sections: [
          {
            id: "body",
            label: "Hero",
            elements: [
              { kind: "heading", id: "h", text: "Gifts", level: 2 },
              field("might", "Might", "integer", 2, { constraints: { min: 0, max: 9 } }),
              field("weight", "Weight carried", "decimal", 1234567.5),
              field("guard", "Guard", "computed", 14),
              field("calling", "Calling", "singleChoice", "scout", {
                constraints: { options: [{ id: "scout", label: "Pathfinder of the high passes" }] },
              }),
              {
                kind: "resource",
                id: "meter_health",
                resourceId: "health",
                label: "Health",
                value: { current: 3, max: 12 },
                min: 0,
                max: 99,
                step: 1,
                resetTo: "max",
                validations: [warning("health", "Badly hurt: rest soon.")],
              },
              field("frozen", "Frozen", "boolean", true),
              testMight,
              action("answer", "Answer a threat", { respondsTo: true }),
              action("camp", "Make camp", { actionKind: "resourceBatch" }),
            ],
          },
          {
            id: "gear",
            label: "Gear",
            elements: [
              { kind: "slot", id: "slot_gear", slotId: "gear", label: "Gear", accepts: ["item"], entries },
              action("strike", "Strike", { entryId: "e1" }),
              action("damage", "Damage with both hands", { entryId: "e1" }),
            ],
          },
          {
            id: "omens",
            label: "Omens",
            elements: [
              action("draw", "Draw an omen", {
                actionKind: "draw",
                deck: { deckId: "omens", label: "Omen deck" },
              }),
              action("shuffle", "Shuffle the omens", {
                actionKind: "shuffle",
                deck: { deckId: "omens", label: "Omen deck" },
              }),
            ],
          },
          {
            id: "notes",
            label: "Notes",
            elements: [
              field("notes", "Notes", "text", "Owes the ferryman a favor.\n\nDo not go back to the mill.", {
                validations: [warning("notes", "Too long to read aloud.", "error")],
              }),
            ],
          },
        ],
      },
    ],
    completionFields: [field("home", "Home", "text", "", { constraints: { maxLength: 40, required: true } })],
    derivedValues: {},
    validations: [warning("luck", "Luck runs out at midnight.")],
  },
  playable: true,
  rights: { manage: true, own: true },
  rules: {
    systemName: "Winter Trail",
    semanticVersion: "1.2.0",
    extensions: [{ name: "Deep Snow", semanticVersion: "1.0.0" }],
  },
  campaignName: "The Ninth Gate",
  portrait: { revision: 0, portrait: null },
  entryImages: [],
  decks: [{ deckId: "omens", label: "Omen deck", total: 12, remaining: 0 }],
  applicableRolls: [
    { rollId: "r1", output: "Damage with both hands: 7 and the target is thrown back", total: 7 },
  ],
} as unknown as CharacterPlay;

export const roll = (more: Partial<Roll> = {}): Roll => ({
  rollId: "r1",
  schemaVersion: "1.0",
  actionId: "test_might",
  expression: "",
  breakdown: { version: "1.0", groups: [], terms: [], rootId: "" } as unknown as Roll["breakdown"],
  dice: [],
  bindings: [],
  total: 0,
  output: "",
  audience: "owner_only",
  ...more,
});

const ANSWERS: Readonly<Record<string, unknown>> = {
  "GET /characters/{characterId}/templates": {
    templates: [
      { id: "spear", label: "Ash spear", kind: "item", grantedActions: [], fields: reach() },
      ...["Bedroll", "Candle", "Flint", "Ice axe", "Lantern", "Rope", "Snow shoes", "Tinder"].map(
        (label) => ({
          id: label,
          label,
          kind: "item",
          grantedActions: [],
          fields: [],
        }),
      ),
      {
        id: "sled",
        label: "Sled",
        kind: "item",
        source: { kind: "system", templateId: "sled", extensionId: "x1" },
        grantedActions: [],
        fields: [],
      },
    ],
  },
  "GET /characters/{characterId}/actions/{actionId}/roll-options": {
    targets: [{ characterId: "c2", name: "Bramble of the Lower Marshes" }],
    rolls: [],
  },
  "GET /characters/{characterId}/rolls/{rollId}/push-options": {
    canPush: true,
    reason: null,
    eligibleDiceIds: ["a"],
  },
  "GET /characters/{characterId}/activity": { events: [], nextCursor: null },
};

function reach() {
  return [
    { kind: "integer", id: "reach", label: "Reach", default: 1, min: 0, max: 9, step: 1, required: false },
  ];
}

const call = (async (route: string) => {
  const answer = ANSWERS[route];
  if (answer === undefined) throw new Error(`No answer for ${route}`);
  return answer;
}) as unknown as Call;

/** Everything that parts of a sheet ask for, without a server and without storage. */
export function SheetHarness({ over = {}, children }: { over?: Partial<Sheet>; children: ReactNode }) {
  const [client] = useState(createQueryClient);
  const sheet: Sheet = {
    characterId: "c1",
    play: PLAY,
    editable: true,
    connected: true,
    waiting: [],
    delayed: false,
    run: () => {},
    ...over,
  };
  return (
    <CallProvider value={call}>
      <StoreProvider value={() => Promise.reject(new Error("Stories store nothing."))}>
        <QueryClientProvider client={client}>
          <SheetProvider value={sheet}>{children}</SheetProvider>
        </QueryClientProvider>
      </StoreProvider>
    </CallProvider>
  );
}
