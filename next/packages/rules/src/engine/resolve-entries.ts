import { resolveRollContext, rollContextReferences } from "./roll-context.ts";
import { characterRuleBindings } from "./rule-bindings.ts";
import type { EvaluationBindings } from "../language/evaluate.ts";
import { derivedEntryError, effectiveEntryDefinition } from "./effective-entry.ts";
import { makePushContext } from "./push.ts";
import type { PushContext } from "./push-context.ts";
import type {
  CharacterEntryV1,
  EntityDefinitionV1,
  GrantedActionV1,
  ObjectTemplateV1,
  SystemPackageV1,
} from "../package/schema/index.ts";
import type {
  CampaignRollContext,
  CommandExecutionId,
  DefinitionId,
  NominalActionResult,
  NormalizedRoll,
  RuntimeResult,
  RuntimeStateV1,
} from "./runtime.ts";
import { createDeterministicRng } from "./deterministic-rng.ts";
import { validateEntryForSlot } from "./entries.ts";
import { resolveObservedValues } from "./resolve.ts";
import { actionEvaluationFailure } from "./action-evaluation.ts";
import { evaluate } from "../language/evaluate.ts";
import { entryItemScope } from "./entry-values.ts";
import { isResourceValue } from "../fields/resource.ts";
import { buildFieldBindings } from "./state.ts";
import { describeRoll, mergeBindings } from "../language/outcomes.ts";
import { decodeActionInputs } from "./actions/inputs.ts";

export type GrantedActionRequest = {
  physical?: import("../dice/physical/resolution.ts").PhysicalDraws | undefined;
  packageValue: SystemPackageV1;
  entity: EntityDefinitionV1;
  state: RuntimeStateV1;
  entryId: string;
  actionId: DefinitionId;
  inputs: Record<DefinitionId, unknown>;
  executionId: CommandExecutionId;
  authoritativeRollSecret: string;
  campaignRoll?: CampaignRollContext;
};

export type GrantedActionOutcome = {
  pushContext?: PushContext;
  state: RuntimeStateV1;
  changedDefinitionIds: DefinitionId[];
  roll: NormalizedRoll | null;
  nominal: NominalActionResult | null;
};

export type GrantedActionOwnership = {
  entry: CharacterEntryV1;
  template: ObjectTemplateV1;
  action: GrantedActionV1;
};

/**
 * Granted-action lookup for `{entryId, actionId}` intents. Entity actions
 * stay on `findOwnedAction` (sheet ownership over package actions); granted
 * actions live on templates and resolve through the entry in state instead.
 * Returns undefined when the entry, template, or granted action is unknown —
 * the caller maps that to `bad_request`, mirroring the entity ownership
 * rejection. Custom entries (`templateId: null`) never own actions.
 */
export function findGrantedAction(
  packageValue: SystemPackageV1,
  state: RuntimeStateV1,
  entryId: string,
  actionId: string,
): GrantedActionOwnership | undefined {
  const entry = state.entries[entryId];
  if (entry === undefined) return undefined;
  const template = effectiveEntryDefinition(packageValue, entry);
  if (template === undefined) return undefined;
  const action = template.grantedActions.find((candidate) => candidate.id === actionId);
  if (action === undefined) return undefined;
  return { entry, template, action };
}

/**
 * Resolves a template-granted action against the merged scope (character
 * fields + entry values, entry winning on collision). Roll actions evaluate
 * like entity actions, including execution-supplied `inputs`; resource bumps
 * mutate the entry's resource value inside a cloned state; nominal actions
 * short-circuit to an activity-only result with display text and no state
 * change, no roll, and no evaluation.
 */
export function resolveGrantedAction(request: GrantedActionRequest): RuntimeResult<GrantedActionOutcome> {
  const owned = findGrantedAction(request.packageValue, request.state, request.entryId, request.actionId);
  if (owned === undefined) {
    const entry = request.state.entries[request.entryId];
    if (entry === undefined) {
      return badRequest("Character entry not found.", request.entryId);
    }
    if (entry.templateId === null) {
      return badRequest("Custom entries grant no actions.", request.actionId);
    }
    return badRequest("Action is not granted by the entry.", request.actionId);
  }
  const { entry, template, action } = owned;

  const siblings = Object.values(request.state.entries).filter(
    (candidate) => candidate.slotId === entry.slotId && candidate.entryId !== entry.entryId,
  ).length;
  const invalidDerived = derivedEntryError(request.packageValue, request.entity, entry, siblings);
  if (invalidDerived) return badRequest(invalidDerived, entry.entryId);
  const validation = validateEntryForSlot(
    entry,
    request.packageValue.slots,
    request.packageValue.templates,
    siblings,
  );
  if (!validation.ok) {
    return badRequest(validation.message, validation.definitionId ?? request.actionId);
  }

  if (request.campaignRoll && (action.nominal === true || action.kind !== "roll")) {
    return badRequest("This action cannot use a campaign roll context.", action.id);
  }
  if (action.nominal === true) {
    return {
      ok: true,
      value: {
        state: request.state,
        changedDefinitionIds: [],
        roll: null,
        nominal: {
          actionId: action.id,
          entryId: entry.entryId,
          output: action.kind === "roll" ? action.outputTemplate : action.label,
        },
      },
    };
  }

  if (action.kind === "resourceBump") {
    return resolveGrantedBump(request, entry, template, action);
  }

  const actionInputs = decodeActionInputs(action.inputs, request.inputs);
  if (!actionInputs.ok) return actionInputs;
  const expression = request.packageValue.expressions.find(
    (candidate) => candidate.id === action.expressionId,
  );
  if (expression === undefined || expression.context !== "roll") return invalidPackage(action.expressionId);
  const observed = resolveObservedValues(request.packageValue, request.entity, request.state);
  if (!observed.ok) return observed;
  const bindings = characterRuleBindings(request.packageValue, request.entity, observed.value.state);
  Object.assign(bindings.fields, observed.value.derivedValues);
  bindings.inputs = actionInputs.value;
  const context = resolveRollContext(request.packageValue, action, request.campaignRoll);
  if (!context.ok) return context;
  Object.assign(bindings, context.value);
  const item = itemRuleBindings(
    request.packageValue,
    template,
    observed.value.state.entries[entry.entryId] ?? entry,
    buildFieldBindings(request.entity, observed.value.state),
  );
  if (!item.ok) return item;
  bindings.item = item.value;
  request.physical?.checkExpression(expression.ast);
  const evaluated = evaluate(
    expression,
    bindings,
    createDeterministicRng(request.authoritativeRollSecret, request.executionId),
    request.packageValue.effectiveLimits,
    request.physical?.draw,
  );
  if (!evaluated.ok) {
    return evaluated.diagnostics.some((diagnostic) => diagnostic.code === "budget_exceeded")
      ? budgetExceeded()
      : invalidPackage(expression.id);
  }
  const failure = actionEvaluationFailure(evaluated, action.id, expression.id);
  if (failure !== null) return { ok: false, error: failure };
  if (evaluated.roll === null) return invalidPackage(expression.id);
  const {
    bindings: read,
    outputValues,
    ...described
  } = describeRoll({
    action,
    expression: (id) => request.packageValue.expressions.find((candidate) => candidate.id === id),
    total: evaluated.roll.total,
    bindings,
    rolled: evaluated.rolled,
    limits: request.packageValue.effectiveLimits,
  });
  const pushContext = makePushContext(request.packageValue, request.entity.id, action, outputValues, entry);
  return {
    ok: true,
    value: {
      state: request.state,
      changedDefinitionIds: [],
      roll: {
        schemaVersion: "1.0",
        ...rollContextReferences(request.campaignRoll),
        actionId: action.id,
        expression: evaluated.roll.expression,
        dice: evaluated.roll.dice,
        breakdown: evaluated.roll.breakdown,
        total: evaluated.roll.total,
        ...described,
        bindings: mergeBindings(evaluated.bindings, read),
        audience: "owner_only",
      },
      nominal: null,
      ...(pushContext === undefined ? {} : { pushContext }),
    },
  };
}

function resolveGrantedBump(
  request: GrantedActionRequest,
  entry: CharacterEntryV1,
  template: ObjectTemplateV1,
  action: Extract<GrantedActionV1, { kind: "resourceBump" }>,
): RuntimeResult<GrantedActionOutcome> {
  const field = template.fields.find((candidate) => candidate.id === action.resourceId);
  if (field?.kind !== "resource") return invalidPackage(action.resourceId);
  const stored = entry.values[action.resourceId];
  if (!isResourceValue(stored)) {
    return badRequest("Granted resource action exceeds its bounds.", action.resourceId);
  }
  const target =
    action.operation.kind === "reset"
      ? field.resetTo === "max"
        ? stored.max
        : field.min
      : stored.current + action.operation.amount;
  if (
    !Number.isFinite(target) ||
    target < field.min ||
    target > stored.max ||
    !onStep(target, field.min, field.step)
  ) {
    return badRequest("Granted resource action exceeds its bounds.", action.resourceId);
  }
  const changed = target !== stored.current;
  const nextState = structuredClone(request.state);
  nextState.entries = {
    ...request.state.entries,
    [entry.entryId]: {
      ...entry,
      values: { ...entry.values, [action.resourceId]: { current: target, max: stored.max } },
    },
  };
  return {
    ok: true,
    value: {
      state: nextState,
      changedDefinitionIds: changed ? [action.resourceId] : [],
      roll: null,
      nominal: null,
    },
  };
}

function itemRuleBindings(
  pkg: SystemPackageV1,
  template: ObjectTemplateV1,
  entry: CharacterEntryV1,
  fields: EvaluationBindings["fields"],
): RuntimeResult<EvaluationBindings["fields"]> {
  const scope = entryItemScope(pkg, template, entry, fields);
  return scope.computedIds.every(scope.derive)
    ? { ok: true, value: scope.item }
    : invalidPackage(template.id);
}

function onStep(value: number, min: number, step: number): boolean {
  if (!Number.isFinite(step) || step <= 0) return false;
  const quotient = (value - min) / step;
  return Math.abs(quotient - Math.round(quotient)) < 1e-9;
}

function badRequest(message: string, definitionId?: string): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "bad_request", message, ...(definitionId === undefined ? {} : { definitionId }) },
  };
}

function budgetExceeded(): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "budget_exceeded", message: "This takes more dice or more steps than are allowed." },
  };
}

function invalidPackage(definitionId: string): RuntimeResult<never> {
  return {
    ok: false,
    error: {
      code: "invalid_package",
      message: "Published package runtime references are invalid.",
      definitionId,
    },
  };
}
