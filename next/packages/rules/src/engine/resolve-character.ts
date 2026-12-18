import { resolveRollContext, rollContextReferences } from "./roll-context.ts";
import { characterRuleBindings } from "./rule-bindings.ts";
import { derivedEntryError } from "./effective-entry.ts";
import { findOwnedAction } from "./action-ownership.ts";
import { makePushContext, resolveRuntimePush } from "./push.ts";
import type { PushContext } from "./push-context.ts";
import { buildCharacterProjection } from "./projection.ts";
import { decodeActionInputs, resolveGrantedAction } from "./resolve-entries.ts";
import { resolveObservedValues } from "./resolve.ts";
import { presetValues } from "./presets.ts";
import { describeRoll, mergeBindings } from "../language/outcomes.ts";
import { resolveDeckAction } from "./decks.ts";
import { createDeterministicRng } from "./deterministic-rng.ts";
import { decodeRuntimeState, initializeState } from "./state.ts";
import { actionEvaluationFailure } from "./action-evaluation.ts";
import { evaluate } from "../language/evaluate.ts";
import type { EntityDefinitionV1, SystemPackageV1 } from "../package/schema/index.ts";
import type {
  CampaignRollContext,
  CommandExecutionId,
  DeckState,
  DefinitionId,
  NominalActionResult,
  NormalizedRoll,
  RuntimeRequest,
  RuntimeResolution,
  RuntimeResourceValue,
  RuntimeResult,
  RuntimeScalar,
  RuntimeStateV1,
  RuntimeStoredValue,
} from "./runtime-types.ts";
import { badRequest, budgetExceeded, invalidPackage, unsupportedImage } from "./runtime-errors.ts";
import { adjustResource, changeResource, sameValue, setResource } from "./resource-edits.ts";

// Resolves one request against a character: initialize, observe, edit a field
// or resource, run an action or push a roll, then observe the result.

export function resolveCharacter(
  packageValue: SystemPackageV1,
  entity: EntityDefinitionV1,
  request: Pick<RuntimeRequest, "state" | "intent">,
  secret: string,
): RuntimeResult<RuntimeResolution> {
  let stateResult: RuntimeResult<RuntimeStateV1>;
  let changedDefinitionIds: DefinitionId[] = [];
  let pendingRoll: {
    actionId: DefinitionId;
    expressionId: DefinitionId;
    inputs: Record<DefinitionId, RuntimeScalar>;
    executionId: CommandExecutionId;
    outputTemplate: string;
    action: Extract<SystemPackageV1["actions"][number], { kind: "roll" }>;
    campaignRoll?: CampaignRollContext;
  } | null = null;
  let roll: NormalizedRoll | null = null;
  let nominal: NominalActionResult | null = null;
  let deck: DeckState | undefined;
  let pushContext: PushContext | undefined;
  if (request.intent.kind === "initialize") {
    if (request.state !== undefined) {
      return {
        ok: false,
        error: { code: "bad_request", message: "Initialize does not accept existing state." },
      };
    }
    if (request.intent.standalone === true && entity.kind === "npc") {
      return {
        ok: false,
        error: {
          code: "bad_request",
          message: "A non-player entity is created by a GM inside a campaign.",
        },
      };
    }
    let values = request.intent.values;
    if (request.intent.preset !== undefined) {
      const preset = presetValues(entity, packageValue.referenceData, request.intent.preset);
      if (preset === null) return badRequest("This entity has no such preset.", request.intent.preset);
      values = { ...preset, ...values };
    }
    stateResult = initializeState(entity, values);
  } else if (request.intent.kind === "observe") {
    if (request.state === undefined) {
      return { ok: false, error: { code: "bad_request", message: "Observe requires state." } };
    }
    stateResult = decodeRuntimeState(entity, request.state);
  } else {
    if (request.state === undefined) {
      return { ok: false, error: { code: "bad_request", message: "Runtime command requires state." } };
    }
    stateResult = decodeRuntimeState(entity, request.state);
    if (!stateResult.ok) return stateResult;

    if (request.intent.kind === "push") {
      const pushed = resolveRuntimePush({
        pkg: packageValue,
        entity,
        state: stateResult.value,
        parent: request.intent.parent,
        context: request.intent.context,
        executionId: request.intent.executionId,
        secret: secret,
        physical: request.intent.physical,
        ...(request.intent.optionsOnly ? { optionsOnly: true } : {}),
      });
      if (!pushed.ok) return pushed;
      roll = pushed.value.roll;
      pushContext = pushed.value.context;
    } else if (request.intent.kind === "set") {
      const fieldId = request.intent.fieldId;
      const field = entity.fields.find((candidate) => candidate.id === fieldId);
      if (field === undefined || field.kind === "computed" || field.kind === "resource") {
        return badRequest("Field is not editable.", request.intent.fieldId);
      }
      if (field.kind === "image" && request.intent.value !== null) {
        return unsupportedImage(field.id);
      }
      const nextState = structuredClone(stateResult.value);
      nextState.values[field.id] = request.intent.value as RuntimeStoredValue;
      const decoded = decodeRuntimeState(entity, nextState);
      if (!decoded.ok) return badRequest("Field value is invalid.", field.id);
      changedDefinitionIds = sameValue(stateResult.value.values[field.id]!, decoded.value.values[field.id]!)
        ? []
        : [field.id];
      stateResult = decoded;
    } else if (request.intent.kind === "bump") {
      const bumped = changeResource(
        entity,
        stateResult.value,
        request.intent.resourceId,
        request.intent.direction === "up" ? 1 : -1,
      );
      if (!bumped.ok) return bumped;
      stateResult = { ok: true, value: bumped.value };
      changedDefinitionIds = [request.intent.resourceId];
    } else if (request.intent.kind === "adjust" || request.intent.kind === "setResource") {
      const edited =
        request.intent.kind === "adjust"
          ? adjustResource(entity, stateResult.value, request.intent.resourceId, request.intent.delta)
          : setResource(entity, stateResult.value, request.intent.resourceId, request.intent);
      if (!edited.ok) return edited;
      changedDefinitionIds = sameValue(
        stateResult.value.values[request.intent.resourceId]!,
        edited.value.values[request.intent.resourceId]!,
      )
        ? []
        : [request.intent.resourceId];
      stateResult = { ok: true, value: edited.value };
    } else if (request.intent.kind === "action" && request.intent.entryId !== undefined) {
      const granted = resolveGrantedAction({
        packageValue,
        entity,
        state: stateResult.value,
        entryId: request.intent.entryId,
        actionId: request.intent.actionId,
        inputs: request.intent.inputs,
        executionId: request.intent.executionId,
        authoritativeRollSecret: secret,
        physical: request.intent.physical,
        ...(request.intent.campaignRoll ? { campaignRoll: request.intent.campaignRoll } : {}),
      });
      if (!granted.ok) return granted;
      stateResult = { ok: true, value: granted.value.state };
      changedDefinitionIds = granted.value.changedDefinitionIds;
      roll = granted.value.roll;
      nominal = granted.value.nominal;
      pushContext = granted.value.pushContext;
    } else {
      const action = findOwnedAction(packageValue, entity.id, request.intent.actionId);
      if (action === undefined)
        return badRequest("Action does not belong to the entity.", request.intent.actionId);
      if (action.kind === "resourceBump") {
        if (request.intent.campaignRoll)
          return badRequest("A resource action cannot use a campaign roll context.", action.id);
        if (Object.keys(request.intent.inputs).length > 0) {
          const definitionId = Object.keys(request.intent.inputs)[0]!;
          return badRequest("Resource actions do not accept inputs.", definitionId);
        }
        const resource = entity.fields.find((field) => field.id === action.resourceId);
        if (resource?.kind !== "resource") return invalidPackage(action.resourceId);
        const current = stateResult.value.values[resource.id] as RuntimeResourceValue;
        const target =
          action.operation.kind === "reset"
            ? resource.resetTo === "max"
              ? current.max
              : resource.min
            : current.current + action.operation.amount;
        const changed = target !== current.current;
        const nextState = structuredClone(stateResult.value);
        nextState.values[resource.id] = { current: target, max: current.max };
        const decoded = decodeRuntimeState(entity, nextState);
        if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", resource.id);
        stateResult = decoded;
        changedDefinitionIds = changed ? [resource.id] : [];
      } else if (action.kind === "resourceBatch") {
        if (request.intent.campaignRoll)
          return badRequest("A resource action cannot use a campaign roll context.", action.id);
        if (Object.keys(request.intent.inputs).length > 0) {
          return badRequest("Resource actions do not accept inputs.", Object.keys(request.intent.inputs)[0]!);
        }
        const nextState = structuredClone(stateResult.value);
        const changed = new Set<string>();
        for (const step of action.steps) {
          const resource = entity.fields.find((field) => field.id === step.resourceId);
          if (resource?.kind !== "resource") return invalidPackage(step.resourceId);
          const current = nextState.values[resource.id] as RuntimeResourceValue;
          const target =
            step.operation.kind === "reset"
              ? resource.resetTo === "max"
                ? current.max
                : resource.min
              : Math.max(resource.min, Math.min(current.max, current.current + step.operation.amount));
          if (target !== current.current) changed.add(resource.id);
          nextState.values[resource.id] = { current: target, max: current.max };
        }
        const decoded = decodeRuntimeState(entity, nextState);
        if (!decoded.ok) return badRequest("Resource action exceeds its bounds.", action.id);
        stateResult = decoded;
        changedDefinitionIds = [...changed].filter(
          (id) => !sameValue(request.state!.values[id]!, decoded.value.values[id]!),
        );
      } else if (action.kind === "draw" || action.kind === "shuffle") {
        if (request.intent.campaignRoll)
          return badRequest("A deck action cannot use a campaign roll context.", action.id);
        if (Object.keys(request.intent.inputs).length > 0) {
          return badRequest("Deck actions do not accept inputs.", Object.keys(request.intent.inputs)[0]!);
        }
        const resolved = resolveDeckAction({
          packageValue,
          action,
          context: request.intent.deck,
          executionId: request.intent.executionId,
          secret: secret,
        });
        if (!resolved.ok) return resolved;
        deck = resolved.value.deck;
        roll = resolved.value.roll;
      } else {
        const actionInputs = decodeActionInputs(action.inputs, request.intent.inputs);
        if (!actionInputs.ok) return actionInputs;
        pendingRoll = {
          action,
          actionId: action.id,
          expressionId: action.expressionId,
          inputs: actionInputs.value,
          executionId: request.intent.executionId,
          outputTemplate: action.outputTemplate,
          ...(request.intent.campaignRoll ? { campaignRoll: request.intent.campaignRoll } : {}),
        };
      }
    }
  }
  if (!stateResult.ok) return stateResult;

  for (const entry of Object.values(stateResult.value.entries)) {
    const siblings = Object.values(stateResult.value.entries).filter(
      (e) => e.slotId === entry.slotId && e.entryId !== entry.entryId,
    ).length;
    const error = derivedEntryError(packageValue, entity, entry, siblings);
    if (error) return { ok: false, error: { code: "invalid_state", message: error } };
  }
  const initialValues =
    request.intent.kind === "initialize"
      ? {
          ...(request.intent.preset === undefined
            ? {}
            : presetValues(entity, packageValue.referenceData, request.intent.preset)),
          ...request.intent.values,
        }
      : undefined;
  const observed = resolveObservedValues(
    packageValue,
    entity,
    stateResult.value,
    initialValues === undefined
      ? {}
      : {
          fill: new Set(
            entity.fields.flatMap((field) =>
              field.kind === "resource" &&
              field.startFull === true &&
              field.maxExpressionId !== undefined &&
              !Object.hasOwn(initialValues, field.id)
                ? [field.id]
                : [],
            ),
          ),
        },
  );
  if (!observed.ok) return observed;
  const observedState = observed.value.state;
  for (const field of entity.fields) {
    if (
      field.kind === "resource" &&
      field.maxExpressionId !== undefined &&
      !sameValue(stateResult.value.values[field.id]!, observedState.values[field.id]!) &&
      !changedDefinitionIds.includes(field.id)
    ) {
      changedDefinitionIds.push(field.id);
    }
  }
  stateResult = { ok: true, value: observedState };
  if (pendingRoll !== null) {
    const expression = packageValue.expressions.find(
      (candidate) => candidate.id === pendingRoll.expressionId,
    );
    if (expression === undefined || expression.context !== "roll")
      return invalidPackage(pendingRoll.expressionId);
    const bindings = characterRuleBindings(packageValue, entity, stateResult.value);
    Object.assign(bindings.fields, observed.value.derivedValues);
    bindings.inputs = pendingRoll.inputs;
    const context = resolveRollContext(packageValue, pendingRoll.action, pendingRoll.campaignRoll);
    if (!context.ok) return context;
    Object.assign(bindings, context.value);
    const physical = request.intent.kind === "action" ? request.intent.physical : undefined;
    physical?.checkExpression(expression.ast);
    const evaluated = evaluate(
      expression,
      bindings,
      createDeterministicRng(secret, pendingRoll.executionId),
      packageValue.effectiveLimits,
      physical?.draw,
    );
    if (!evaluated.ok) {
      return evaluated.diagnostics.some((diagnostic) => diagnostic.code === "budget_exceeded")
        ? budgetExceeded()
        : invalidPackage(expression.id);
    }
    const failure = actionEvaluationFailure(evaluated, pendingRoll.actionId, expression.id);
    if (failure !== null) return { ok: false, error: failure };
    if (evaluated.roll === null) return invalidPackage(expression.id);
    const {
      bindings: read,
      outputValues,
      ...described
    } = describeRoll({
      action: pendingRoll.action,
      expression: (id) => packageValue.expressions.find((candidate) => candidate.id === id),
      total: evaluated.roll.total,
      bindings,
      rolled: evaluated.rolled,
      limits: packageValue.effectiveLimits,
    });
    pushContext = makePushContext(packageValue, entity.id, pendingRoll.action, outputValues);
    roll = {
      ...rollContextReferences(pendingRoll.campaignRoll),
      actionId: pendingRoll.actionId,
      expression: evaluated.roll.expression,
      dice: evaluated.roll.dice,
      breakdown: evaluated.roll.breakdown,
      total: evaluated.roll.total,
      ...described,
      bindings: mergeBindings(evaluated.bindings, read),
      audience: "owner_only",
    };
  }
  const projection = buildCharacterProjection({
    packageValue,
    entity,
    state: stateResult.value,
    derivedValues: observed.value.derivedValues,
    validations: observed.value.validations,
  });
  return {
    ok: true,
    value: {
      versionId: packageValue.versionId,
      packageChecksum: packageValue.integrity.checksum,
      state: stateResult.value,
      derivedValues: observed.value.derivedValues,
      validations: observed.value.validations,
      changedDefinitionIds,
      roll,
      nominal,
      ...(deck === undefined ? {} : { deck }),
      ...(pushContext ? { pushContext } : {}),
      projection,
    },
  };
}
