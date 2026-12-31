import type {
  DrawActionV1,
  ResourceBatchActionV1,
  ResourceBumpActionV1,
  RollActionV1,
  ShuffleActionV1,
} from "./schema/index.ts";

// One entity action of each kind, for tests of what actions name and do.

export const roll: RollActionV1 = {
  kind: "roll",
  id: "check",
  label: "Check",
  expressionId: "check_expr",
  inputs: [{ id: "bonus", label: "Bonus", valueType: "integer", required: false, default: 0 }],
  outputTemplate: "{total}",
  outcomes: [{ expressionId: "outcome_expr" } as never],
  details: [{ expressionId: "detail_expr" } as never],
};
export const bump: ResourceBumpActionV1 = {
  kind: "resourceBump",
  id: "hurt",
  label: "Hurt",
  resourceId: "health",
  operation: { kind: "delta", amount: -2 },
};
export const batch: ResourceBatchActionV1 = {
  kind: "resourceBatch",
  id: "rest",
  label: "Rest",
  steps: [
    { resourceId: "health", operation: { kind: "delta", amount: 100 } },
    { resourceId: "health", operation: { kind: "delta", amount: -1 } },
  ],
};
export const draw: DrawActionV1 = { kind: "draw", id: "draw_card", label: "Draw", deckId: "tarot", count: 2 };
export const shuffle: ShuffleActionV1 = {
  kind: "shuffle",
  id: "shuffle_cards",
  label: "Shuffle",
  deckId: "lost",
};
