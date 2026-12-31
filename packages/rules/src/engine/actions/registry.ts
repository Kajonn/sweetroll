import type { ActionV1 } from "../../package/schema/index.ts";
import type { ActionBehaviour } from "./action-kind.ts";
import { drawAction, shuffleAction } from "./deck-actions.ts";
import { resourceBatchAction, resourceBumpAction } from "./resources.ts";
import { rollAction } from "./roll.ts";

/**
 * The behaviour of every entity action kind. A kind the action schema allows
 * but this lacks fails to compile. What each kind names lives with the schema,
 * in `package/action-references.ts`.
 */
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
