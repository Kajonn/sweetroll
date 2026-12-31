import type { ActionV1 } from "./schema/actions.ts";

// The definitions each entity action kind names. Publication checks read these
// to find missing expressions, decks and resources, and the engine reads them
// to find the deck an action uses. A kind the action schema allows but this
// table lacks fails to compile.

/** A definition an action names, and where in the action it is named. */
export type ActionReference = { kind: "expression" | "deck" | "resource"; id: string; path: string };

type References<A> = (action: A) => ActionReference[];

/** The expressions a roll action names: its formula, then its outcomes and details. */
export function rollReferences(action: {
  expressionId: string;
  outcomes?: { expressionId: string }[];
  details?: { expressionId: string }[];
}): ActionReference[] {
  return [
    { kind: "expression", id: action.expressionId, path: "/expressionId" },
    ...(["outcomes", "details"] as const).flatMap((list) =>
      (action[list] ?? []).map(
        (entry, index): ActionReference => ({
          kind: "expression",
          id: entry.expressionId,
          path: `/${list}/${index}/expressionId`,
        }),
      ),
    ),
  ];
}

const deckReferences = (action: { deckId: string }): ActionReference[] => [
  { kind: "deck", id: action.deckId, path: "/deckId" },
];

const ACTION_REFERENCES = {
  roll: rollReferences,
  resourceBump: (action) => [{ kind: "resource", id: action.resourceId, path: "/resourceId" }],
  resourceBatch: (action) =>
    action.steps.map((step, index) => ({
      kind: "resource",
      id: step.resourceId,
      path: `/steps/${index}/resourceId`,
    })),
  draw: deckReferences,
  shuffle: deckReferences,
} satisfies { [K in ActionV1["kind"]]: References<Extract<ActionV1, { kind: K }>> };

/** Every expression, deck and resource the action names, with its path in the action. */
export function actionReferences(action: ActionV1): ActionReference[] {
  return (ACTION_REFERENCES[action.kind] as References<ActionV1>)(action);
}

/** Resources of the acting entity the action changes. */
export function actionResourceIds(action: ActionV1): string[] {
  return actionReferences(action).flatMap((reference) =>
    reference.kind === "resource" ? [reference.id] : [],
  );
}

/** The deck the action draws from or shuffles; null for every other action. */
export function actionDeckId(action: ActionV1): string | null {
  return actionReferences(action).find((reference) => reference.kind === "deck")?.id ?? null;
}
