import type { SystemDocumentV1 } from "@sweetroll/rules/schema";

// Winter Trail: a small original system with one of everything that a sheet
// can have. The tests play it, so its dice are made to be certain where a
// result matters: a die with one side always shows a 1.

type Expression = SystemDocumentV1["expressions"][number];
type Field = SystemDocumentV1["entities"][number]["fields"][number];

const expressions: Expression[] = [];
function expression(
  id: string,
  context: Expression["context"],
  source: string,
  resultType: Expression["resultType"] = "number",
): string {
  const fallback = { number: 0, boolean: false, text: "" }[resultType];
  expressions.push({ id, context, resultType, source, fallback });
  return id;
}

const integer = (id: string, label: string, initial: number, max: number): Field => ({
  kind: "integer",
  id,
  label,
  default: initial,
  min: 0,
  max,
  step: 1,
  required: false,
});
const text = (id: string, label: string, maxLength: number, required = false): Field => ({
  kind: "text",
  id,
  label,
  default: "",
  required,
  minLength: 0,
  maxLength,
});
const resource = (id: string, label: string, max: number): Field => ({
  kind: "resource",
  id,
  label,
  default: { current: max, max },
  min: 0,
  max: 99,
  step: 1,
  resetTo: "max",
});

const weapon = (id: string, label: string, damage: string): SystemDocumentV1["templates"][number] => ({
  kind: "item",
  id,
  label,
  fields: [
    integer("reach", "Reach", 1, 9),
    { kind: "boolean", id: "drawn", label: "Drawn", default: true, required: false },
  ],
  grantedActions: [
    {
      kind: "roll",
      id: "strike",
      label: "Strike",
      inputs: [],
      outputTemplate: "Strike: {total}",
      expressionId: "strike_roll",
      target: { entityId: "hero", optional: true },
    },
    {
      kind: "roll",
      id: `${id}_damage`,
      label: "Damage",
      inputs: [],
      outputTemplate: "{total} damage",
      expressionId: expression(`${id}_damage_roll`, "roll", damage),
    },
  ],
});

const plain = (label: string): SystemDocumentV1["templates"][number] => ({
  kind: "item",
  id: label.toLowerCase().replace(" ", "_"),
  label,
  fields: [],
  grantedActions: [],
});

const DICE = `group("dice", "Trail dice", dice(2, 1))`;
expression("strike_roll", "roll", `keepHighest(${DICE}, 1) + fields.might`);

export const trailDocument: SystemDocumentV1 = {
  schemaVersion: "2.0",
  metadata: {
    name: "Winter Trail",
    description: "An original system for the tests of the sheet.",
    language: "en",
    defaultDice: "d6",
    presentation: { colorPreset: "blue" },
  },
  entities: [
    {
      id: "hero",
      label: "Hero",
      kind: "playable",
      fields: [
        integer("might", "Might", 2, 9),
        integer("grace", "Grace", 1, 9),
        {
          kind: "computed",
          id: "guard",
          label: "Guard",
          valueType: "number",
          expressionId: expression("guard_value", "computed", "10 + fields.grace"),
        },
        {
          kind: "singleChoice",
          id: "calling",
          label: "Calling",
          required: false,
          default: "warden",
          options: [
            { id: "warden", label: "Warden" },
            { id: "scout", label: "Scout" },
          ],
        },
        {
          kind: "multiChoice",
          id: "tongues",
          label: "Tongues",
          required: false,
          default: ["river"],
          options: [
            { id: "river", label: "River speech" },
            { id: "hill", label: "Hill speech" },
            { id: "old", label: "Old speech" },
          ],
        },
        { kind: "boolean", id: "frozen", label: "Frozen", default: false, required: false },
        text("notes", "Notes", 2000),
        text("home", "Home", 80, true),
        resource("health", "Health", 12),
        resource("supplies", "Supplies", 5),
      ],
    },
  ],
  referenceData: [
    {
      id: "omens",
      label: "Omens",
      records: ["Crow", "Lantern", "Ford"].map((label) => ({
        id: label.toLowerCase(),
        label,
        values: { text: `The ${label.toLowerCase()} shows the way.` },
      })),
    },
  ],
  decks: [{ id: "omen_deck", label: "Omen deck", datasetId: "omens" }],
  sheets: [
    {
      id: "main",
      label: "Hero",
      targetEntityId: "hero",
      sections: [
        {
          id: "body",
          label: "Hero",
          elements: [
            { kind: "heading", id: "h_hero", text: "Hero", level: 2 },
            ...["might", "grace", "guard", "calling"].map(
              (fieldId) => ({ kind: "field", id: `show_${fieldId}`, fieldId }) as const,
            ),
            { kind: "resource", id: "meter_health", resourceId: "health" },
            { kind: "resource", id: "meter_supplies", resourceId: "supplies" },
            { kind: "field", id: "show_frozen", fieldId: "frozen" },
            { kind: "action", id: "use_test", actionId: "test_might" },
            { kind: "action", id: "use_camp", actionId: "camp" },
            { kind: "action", id: "use_ration", actionId: "ration" },
          ],
        },
        { id: "gear_section", label: "Gear", elements: [{ kind: "slot", id: "show_gear", slotId: "gear" }] },
        {
          id: "omen_section",
          label: "Omens",
          elements: [
            { kind: "action", id: "use_draw", actionId: "draw_omen" },
            { kind: "action", id: "use_shuffle", actionId: "shuffle_omens" },
          ],
        },
      ],
    },
    {
      id: "story",
      label: "Story",
      targetEntityId: "hero",
      sections: [
        {
          id: "tongue_section",
          label: "Speech",
          elements: [{ kind: "field", id: "show_tongues", fieldId: "tongues" }],
        },
        {
          id: "note_section",
          label: "Notes",
          elements: [{ kind: "field", id: "show_notes", fieldId: "notes" }],
        },
      ],
    },
  ],
  expressions,
  actions: [
    {
      kind: "roll",
      id: "test_might",
      label: "Test Might",
      inputs: [
        { id: "edge", label: "Edge", valueType: "boolean", required: false, default: false },
        { id: "bonus", label: "Bonus", valueType: "integer", required: false, default: 0 },
      ],
      outputTemplate: "Might: {total}",
      expressionId: expression(
        "test_roll",
        "roll",
        `${DICE} + fields.might + inputs.bonus + if(inputs.edge, 1, 0)`,
      ),
      outcomes: [
        {
          id: "great",
          label: "Great success",
          expressionId: expression("is_great", "outcome", "roll.total >= 8", "boolean"),
        },
        {
          id: "weak",
          label: "Weak success",
          expressionId: expression("is_weak", "outcome", "true", "boolean"),
        },
      ],
      pushPolicy: {
        version: "1.0",
        maxAttempts: 1,
        successThreshold: 99,
        allowOnSuccess: true,
        groups: [{ groupId: "dice", lockedFaces: [], reportedFaces: [] }],
      },
    },
    {
      kind: "resourceBatch",
      id: "camp",
      label: "Make camp",
      steps: [{ resourceId: "health", operation: { kind: "reset" } }],
    },
    {
      kind: "resourceBump",
      id: "ration",
      label: "Eat a ration",
      resourceId: "supplies",
      operation: { kind: "delta", amount: -1 },
    },
    { kind: "draw", id: "draw_omen", label: "Draw an omen", deckId: "omen_deck", count: 2 },
    { kind: "shuffle", id: "shuffle_omens", label: "Shuffle the omens", deckId: "omen_deck" },
  ],
  validations: [
    {
      id: "low_health",
      expressionId: expression("health_ok", "validation", "fields.health.current > 3", "boolean"),
      severity: "warning",
      message: "Badly hurt: rest soon.",
      targetId: "health",
    },
  ],
  templates: [
    weapon("spear", "Ash spear", `group("dice", "Trail dice", dice(3, 1))`),
    weapon("axe", "Ice axe", `group("dice", "Trail dice", dice(5, 1))`),
    ...["Rope", "Bedroll", "Candle", "Flint", "Lantern", "Snow shoes", "Tinder"].map(plain),
  ],
  slots: [{ id: "gear", label: "Gear", accepts: ["item"], maxEntries: 10 }],
};
