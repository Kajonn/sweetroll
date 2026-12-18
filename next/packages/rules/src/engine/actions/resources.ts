import type {
  ResourceBatchActionV1,
  ResourceBumpActionV1,
  ResourceFieldV1,
} from "../../package/schema/index.ts";
import { sameValue } from "../resource-edits.ts";
import { badRequest, invalidPackage } from "../runtime-errors.ts";
import type { RuntimeResourceValue, RuntimeResult } from "../runtime-types.ts";
import { decodeRuntimeState } from "../state.ts";
import { refuseInputs, type ActionBehaviour, type ActionEffect, type ActionRun } from "./action-kind.ts";

type Operation = ResourceBumpActionV1["operation"];

function target(resource: ResourceFieldV1, current: RuntimeResourceValue, operation: Operation): number {
  if (operation.kind === "reset") return resource.resetTo === "max" ? current.max : resource.min;
  return current.current + operation.amount;
}

/** Resource actions change the character only; they take no inputs and no campaign roll context. */
function refuseRollContext(id: string, run: ActionRun): RuntimeResult<never> | undefined {
  if (run.campaignRoll) return badRequest("A resource action cannot use a campaign roll context.", id);
  const input = refuseInputs(run.inputs);
  return input === undefined ? undefined : badRequest("Resource actions do not accept inputs.", input);
}

/** Changes one resource by an amount, or resets it; leaving its bounds is an error. */
export const resourceBumpAction: ActionBehaviour<ResourceBumpActionV1> = {
  references: (action) => [{ kind: "resource", id: action.resourceId, path: "/resourceId" }],
  inputs: () => [],
  deckView: () => undefined,
  execute(action, run): RuntimeResult<ActionEffect> {
    const refused = refuseRollContext(action.id, run);
    if (refused) return refused;
    const resource = run.entity.fields.find((field) => field.id === action.resourceId);
    if (resource?.kind !== "resource") return invalidPackage(action.resourceId);
    const current = run.state.values[resource.id] as RuntimeResourceValue;
    const next = target(resource, current, action.operation);
    const nextState = structuredClone(run.state);
    nextState.values[resource.id] = { current: next, max: current.max };
    const decoded = decodeRuntimeState(run.entity, nextState);
    if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", resource.id);
    return {
      ok: true,
      value: { state: decoded.value, changedDefinitionIds: next !== current.current ? [resource.id] : [] },
    };
  },
};

/**
 * Design 6.4: ordered resets and amounts over the entity's own resources in
 * one command, such as a long rest. Amounts stop at the resource's bounds.
 */
export const resourceBatchAction: ActionBehaviour<ResourceBatchActionV1> = {
  references: (action) =>
    action.steps.map((step, index) => ({
      kind: "resource",
      id: step.resourceId,
      path: `/steps/${index}/resourceId`,
    })),
  inputs: () => [],
  deckView: () => undefined,
  execute(action, run): RuntimeResult<ActionEffect> {
    const refused = refuseRollContext(action.id, run);
    if (refused) return refused;
    const nextState = structuredClone(run.state);
    const changed = new Set<string>();
    for (const step of action.steps) {
      const resource = run.entity.fields.find((field) => field.id === step.resourceId);
      if (resource?.kind !== "resource") return invalidPackage(step.resourceId);
      const current = nextState.values[resource.id] as RuntimeResourceValue;
      const next =
        step.operation.kind === "reset"
          ? target(resource, current, step.operation)
          : Math.max(resource.min, Math.min(current.max, target(resource, current, step.operation)));
      if (next !== current.current) changed.add(resource.id);
      nextState.values[resource.id] = { current: next, max: current.max };
    }
    const decoded = decodeRuntimeState(run.entity, nextState);
    if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", action.id);
    return {
      ok: true,
      value: {
        state: decoded.value,
        changedDefinitionIds: [...changed].filter(
          (id) => !sameValue(run.state.values[id]!, decoded.value.values[id]!),
        ),
      },
    };
  },
};
