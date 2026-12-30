import { adjusted, assigned, bumped, onStep } from "../fields/resource-steps.ts";
import type { EntityDefinitionV1 } from "../package/schema/index.ts";
import { badRequest } from "./runtime-errors.ts";
import type {
  RuntimeResourceValue,
  RuntimeResult,
  RuntimeStateV1,
  RuntimeStoredValue,
} from "./runtime-types.ts";
import { decodeRuntimeState } from "./state.ts";

// Edits of a character's resource values, checked against the entity.

export function changeResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  direction: 1 | -1,
): RuntimeResult<RuntimeStateV1> {
  const resource = entity.fields.find((field) => field.id === resourceId);
  if (resource?.kind !== "resource") return badRequest("Resource does not belong to the entity.", resourceId);
  const current = state.values[resource.id] as RuntimeResourceValue;
  const nextState = structuredClone(state);
  nextState.values[resource.id] = bumped(current, resource, direction);
  const decoded = decodeRuntimeState(entity, nextState);
  return decoded.ok ? decoded : badRequest("Resource bump exceeds its bounds.", resource.id);
}

function resourceOf(entity: EntityDefinitionV1, state: RuntimeStateV1, resourceId: string) {
  const resource = entity.fields.find((field) => field.id === resourceId);
  if (resource?.kind !== "resource") return undefined;
  return { resource, value: state.values[resource.id] as RuntimeResourceValue };
}

function withResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  value: RuntimeResourceValue,
): RuntimeResult<RuntimeStateV1> {
  const nextState = structuredClone(state);
  nextState.values[resourceId] = value;
  const decoded = decodeRuntimeState(entity, nextState);
  return decoded.ok ? decoded : badRequest("Resource value is outside its bounds or step.", resourceId);
}

/** Applies an amount such as damage or healing; the result stops at the minimum and the stored maximum. */
export function adjustResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  delta: unknown,
): RuntimeResult<RuntimeStateV1> {
  const owned = resourceOf(entity, state, resourceId);
  if (owned === undefined) return badRequest("Resource does not belong to the entity.", resourceId);
  if (typeof delta !== "number" || !Number.isFinite(delta) || delta === 0) {
    return badRequest("Resource amount must be a non-zero number.", resourceId);
  }
  if (!onStep(delta, 0, owned.resource.step)) {
    return badRequest("Resource amount must be a multiple of the resource's step.", resourceId);
  }
  return withResource(entity, state, resourceId, adjusted(owned.value, owned.resource, delta));
}

/** Sets current and/or maximum. Lowering the maximum alone lowers a higher current value with it. */
export function setResource(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
  resourceId: string,
  input: { current?: unknown; max?: unknown },
): RuntimeResult<RuntimeStateV1> {
  const owned = resourceOf(entity, state, resourceId);
  if (owned === undefined) return badRequest("Resource does not belong to the entity.", resourceId);
  if (owned.resource.maxExpressionId !== undefined && input.max !== undefined) {
    return badRequest("This resource maximum is calculated by the rules.", resourceId);
  }
  if (input.current === undefined && input.max === undefined) {
    return badRequest("Provide a current value, a maximum, or both.", resourceId);
  }
  for (const value of [input.current, input.max]) {
    if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) {
      return badRequest("Resource values must be numbers.", resourceId);
    }
  }
  return withResource(
    entity,
    state,
    resourceId,
    assigned(owned.value, input as Partial<RuntimeResourceValue>),
  );
}

export function sameValue(left: RuntimeStoredValue, right: RuntimeStoredValue): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
