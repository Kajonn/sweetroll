import type { RollActionV1 } from "../../package/schema/index.ts";
import { decodeActionInputs } from "./inputs.ts";
import type { CampaignRollContext, DefinitionId, RuntimeScalar } from "../runtime-types.ts";
import type { ActionBehaviour } from "./action-kind.ts";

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

export const rollAction: ActionBehaviour<RollActionV1> = {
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
