import type { CharacterProjectionV1, CampaignRollContext, NormalizedRoll, RuntimeResult } from "./runtime.ts";
import type { ActionV1, RollActionV1, SystemPackageV1 } from "../package/schema/index.ts";
import type { EvaluationBindings } from "../language/evaluate.ts";
import { resolveObservedValues } from "./resolve.ts";
import { decodeRuntimeState, buildFieldBindings } from "./state.ts";
import { targetEntityIds } from "../language/targets.ts";
export { targetEntityIds };

export function campaignRollRequirements(action: ActionV1): Pick<RollActionV1, "target" | "respondsTo"> {
  return action.kind === "roll"
    ? {
        ...(action.target ? { target: action.target } : {}),
        ...(action.respondsTo ? { respondsTo: action.respondsTo } : {}),
      }
    : {};
}

type RollContextBindings = Pick<EvaluationBindings, "target" | "opposed">;

export function resolveRollContext(
  pkg: SystemPackageV1,
  action: RollActionV1,
  context: CampaignRollContext | undefined,
): RuntimeResult<RollContextBindings> {
  const badRequest = (message: string): RuntimeResult<never> => ({
    ok: false,
    error: { code: "bad_request", message, definitionId: action.id },
  });
  const target = context?.target;
  const opposed = context?.opposed;
  if (action.target && !action.target.optional && !target)
    return badRequest("Select a target character for this action.");
  if (!action.target && target) return badRequest("This action does not accept a target character.");
  if (action.respondsTo && !opposed) return badRequest("Select a recorded roll to respond to.");
  if (!action.respondsTo && opposed) return badRequest("This action does not respond to a recorded roll.");

  const bindings: RollContextBindings = {};
  if (target) {
    const entity = pkg.entities.find((candidate) => candidate.id === target.entityId);
    if (!entity || !targetEntityIds(action.target).includes(entity.id)) {
      return { ok: false, error: { code: "not_found", message: "Target character not found." } };
    }
    const decoded = decodeRuntimeState(entity, target.state);
    if (!decoded.ok) return decoded;
    const observed = resolveObservedValues(pkg, entity, decoded.value);
    if (!observed.ok) return observed;
    bindings.target = {
      ...buildFieldBindings(entity, observed.value.state),
      ...observed.value.derivedValues,
    };
  }
  if (opposed) bindings.opposed = { total: opposed.total };
  return { ok: true, value: bindings };
}

export function rollContextReferences(
  context: CampaignRollContext | undefined,
): Pick<NormalizedRoll, "targetCharacterId" | "respondsTo"> {
  return {
    ...(context?.target ? { targetCharacterId: context.target.characterId } : {}),
    ...(context?.opposed ? { respondsTo: context.opposed.rollId } : {}),
  };
}

export function findProjectedAction(
  projection: CharacterProjectionV1,
  actionId: string,
  entryId: string | undefined,
) {
  return projection.sheets
    .flatMap((sheet) => sheet.sections)
    .flatMap((section) => section.elements)
    .find(
      (element): element is Extract<typeof element, { kind: "action" }> =>
        element.kind === "action" && element.actionId === actionId && element.entryId === entryId,
    );
}
