import type { ActionV1 } from "../../package/schema/index.ts";
import type { ActionBehaviour } from "./action-kind.ts";
import { drawAction, shuffleAction } from "./deck-actions.ts";
import { resourceBatchAction, resourceBumpAction } from "./resources.ts";
import { rollAction } from "./roll.ts";

/** The behaviour of every entity action kind. A kind the action schema allows but this lacks fails to compile. */
const ACTION_KINDS = {
  roll: rollAction,
  resourceBump: resourceBumpAction,
  resourceBatch: resourceBatchAction,
  draw: drawAction,
  shuffle: shuffleAction,
} satisfies { [K in ActionV1["kind"]]: ActionBehaviour<Extract<ActionV1, { kind: K }>> };

export function actionKind<A extends ActionV1>(action: A): ActionBehaviour<A> {
  return ACTION_KINDS[action.kind] as unknown as ActionBehaviour<A>;
}

/** Resources of the acting entity the action changes. */
export function actionResourceIds(action: ActionV1): string[] {
  return actionKind(action)
    .references(action)
    .flatMap((reference) => (reference.kind === "resource" ? [reference.id] : []));
}

/** The deck the action draws from or shuffles; null for every other action. */
export function actionDeckId(action: ActionV1): string | null {
  return (
    actionKind(action)
      .references(action)
      .find((reference) => reference.kind === "deck")?.id ?? null
  );
}
