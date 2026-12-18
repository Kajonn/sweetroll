import type { RollActionV1 } from "../../package/schema/index.ts";
import { decodeActionInputs } from "./inputs.ts";
import type { CampaignRollContext, DefinitionId, RuntimeScalar } from "../runtime-types.ts";
import type { ActionBehaviour, ActionReference } from "./action-kind.ts";

/** A roll whose inputs are decoded; it is evaluated once the character is observed. */
export type PendingRoll = {
  actionId: DefinitionId;
  expressionId: DefinitionId;
  inputs: Record<DefinitionId, RuntimeScalar>;
  executionId: string;
  outputTemplate: string;
  action: RollActionV1;
  campaignRoll?: CampaignRollContext;
};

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

export const rollAction: ActionBehaviour<RollActionV1> = {
  references: rollReferences,
  inputs: (action) => action.inputs,
  deckView: () => undefined,
  execute(action, run) {
    const inputs = decodeActionInputs(action.inputs, run.inputs);
    if (!inputs.ok) return inputs;
    return {
      ok: true,
      value: {
        pendingRoll: {
          action,
          actionId: action.id,
          expressionId: action.expressionId,
          inputs: inputs.value,
          executionId: run.executionId,
          outputTemplate: action.outputTemplate,
          ...(run.campaignRoll ? { campaignRoll: run.campaignRoll } : {}),
        },
      },
    };
  },
};
