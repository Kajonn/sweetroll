import { fieldWithDatasetOptions } from "../package/reference-data.ts";
import { slotEnvironment } from "./slots.ts";
import { namedGroups } from "./groups.ts";
import { outputPlaceholders, placeholderProblem } from "./outcomes.ts";
import { targetEntityIds } from "./targets.ts";
import { validatePushPolicies } from "./push-policy.ts";
import type { PackageDiagnostic } from "../package/diagnostics.ts";
import type { SystemDocumentV1, SystemPackageV1, ValueType } from "../package/schema/index.ts";
import type { UnsignedSystemPackageV1 } from "../package/schema/index.ts";
import { signSystemPackage } from "../package/canonical.ts";
import { PACKAGE_LIMITS } from "../package/limits.ts";
import { compileExpression, type CompileResult, type CompiledExpressionBody } from "./compile.ts";
import { entityFieldTypes, type ExpressionCompileEnv, type FieldBindingType } from "./typecheck.ts";
import { checkComputedFields, checkSheetsAndData, scopeDiagnostic } from "./document-checks.ts";
import { expressionOwners, type RollAction } from "./document-owners.ts";

export { grantedEntityFieldsForKind } from "./document-owners.ts";
export { cycleInComputedFields } from "./document-checks.ts";

export type CompileDocumentOpts = {
  systemId: string;
  versionId: string;
  semanticVersion: string;
};

export function actionInputTypes(
  inputs: readonly { id: string; valueType: string }[],
): Record<string, ValueType> {
  const types: Record<string, ValueType> = {};
  for (const input of inputs) types[input.id] = actionInputToValueType(input);
  return types;
}

function actionInputToValueType(input: { valueType: string }): ValueType {
  switch (input.valueType) {
    case "integer":
      return "number";
    case "decimal":
      return "number";
    case "boolean":
      return "boolean";
    case "text":
      return "text";
  }
  return "text";
}

export function compileDocument(
  document: SystemDocumentV1,
  opts: CompileDocumentOpts,
): CompileResult<SystemPackageV1> {
  const checked = checkSheetsAndData(document);
  if (!checked.ok) return checked;
  const actionTargets = checked.value;
  const entityEnvironments = new Map<string, ExpressionCompileEnv>();
  for (const entity of document.entities) {
    entityEnvironments.set(entity.id, {
      fields: entityFieldTypes(entity.fields),
      inputs: {},
      slots: slotEnvironment(document, entity.id),
    });
  }
  const owned = expressionOwners(document, entityEnvironments);
  if (!owned.ok) return owned;
  const {
    computedOwners,
    templateEnvironments,
    storedEntityFields,
    grantedEntityFields,
    validationOwners,
    validationTargets,
    rollActions,
    templateRollActions,
    outcomeUses,
    describedActions,
  } = owned.value;
  const rollEnvironments = new Map<string, ExpressionCompileEnv>();

  const compiled: CompiledExpressionBody[] = [];
  const deferredOutcomes: number[] = [];
  // Every wrong formula is reported, so that an author sees them all at once.
  const wrong: PackageDiagnostic[] = [];

  for (const [expressionIndex, expr] of document.expressions.entries()) {
    if (expr.context === "outcome") {
      deferredOutcomes.push(expressionIndex);
      continue;
    }
    if (outcomeUses.has(expr.id)) {
      return scopeDiagnostic(
        "invalid_expression",
        outcomeUses.get(expr.id)![0]!.path,
        "An outcome or detail must use an expression of the outcome kind.",
      );
    }
    const templateRolls = templateRollActions.get(expr.id) ?? [];
    const owners =
      expr.context === "computed"
        ? computedOwners.get(expr.id)
        : expr.context === "validation"
          ? validationOwners.get(expr.id)
          : new Set([
              ...(rollActions.get(expr.id) ?? [])
                .map((action) => actionTargets.get(action.id))
                .filter((owner) => owner !== undefined),
              ...templateRolls.map((roll) => roll.templateId),
            ]);
    const actions =
      expr.context === "roll"
        ? [...(rollActions.get(expr.id) ?? []), ...templateRolls.map((roll) => roll.action)]
        : [];
    const ownerIds = [...(owners ?? [])];
    const sharedByTemplates =
      ownerIds.length > 0 &&
      ownerIds.every((id) => templateEnvironments.has(id)) &&
      (rollActions.get(expr.id) ?? []).length === 0;
    if (!sharedByTemplates && (ownerIds.length > 1 || actions.length > 1)) {
      return scopeDiagnostic(
        "invalid_expression",
        expr.id,
        "Expression cannot be shared across different owners.",
      );
    }
    if (actions.length > 1 && actions.some((other) => !sameRollContract(actions[0]!, other))) {
      return scopeDiagnostic(
        "invalid_expression",
        expr.id,
        "Actions that share a formula must declare the same inputs, target, outcomes and details.",
      );
    }
    const owner = ownerIds[0];
    const entityEnv = owner === undefined ? undefined : entityEnvironments.get(owner);
    const templateOwned = ownerIds.length > 0 && ownerIds.every((id) => templateEnvironments.has(id));
    const templateEnv = templateOwned
      ? { item: commonFields(ownerIds.map((id) => templateEnvironments.get(id)?.item ?? {})) }
      : undefined;
    const env: ExpressionCompileEnv = {
      fields:
        templateRolls.length > 0
          ? commonFields(ownerIds.map((id) => grantedEntityFields.get(id) ?? {}))
          : templateEnv !== undefined && expr.context === "computed"
            ? commonFields(ownerIds.map((id) => storedEntityFields.get(id) ?? {}))
            : (entityEnv?.fields ?? {}),
      inputs: {},
      dice: document.dice,
      datasets: document.referenceData,
      ...(templateEnv?.item === undefined ? {} : { item: templateEnv.item }),
      ...(entityEnv?.slots === undefined ? {} : { slots: entityEnv.slots }),
    };
    const action = actions[0];
    if (action !== undefined) {
      // An optional target is read by outcomes and details only (added below).
      if (action.target && !action.target.optional)
        env.target = commonTargetFields(action.target, entityEnvironments);
      if (action.respondsTo) env.opposed = { total: "number" };
      for (const actionInput of action.inputs) {
        env.inputs[actionInput.id] = actionInputToValueType(actionInput);
      }
    }
    const result = compileExpression(expr.source, {
      env,
      resultType: expr.resultType,
      context: expr.context,
      fallback: expr.fallback,
    });
    if (!result.ok) {
      wrong.push(...result.diagnostics.map((d) => ({ ...d, path: expr.id })));
      continue;
    }
    compiled[expressionIndex] = result.value;
    if (expr.context === "roll") rollEnvironments.set(expr.id, env);
  }

  if (wrong.length > 0) return { ok: false, diagnostics: wrong };

  const expressionIndexes = new Map(document.expressions.map((expression, index) => [expression.id, index]));
  for (const expressionIndex of deferredOutcomes) {
    const expr = document.expressions[expressionIndex]!;
    const uses = outcomeUses.get(expr.id) ?? [];
    // Actions that share a roll formula share its outcomes too.
    const sharedRoll =
      uses.length > 1 &&
      new Set(uses.map((use) => use.actionPath)).size === uses.length &&
      uses.every(
        (use) => use.list === uses[0]!.list && use.action.expressionId === uses[0]!.action.expressionId,
      );
    if (uses.length !== 1 && !sharedRoll) {
      return scopeDiagnostic(
        "invalid_expression",
        expr.id,
        uses.length === 0
          ? "An outcome expression must be used by one outcome or detail of a roll action."
          : "Expression cannot be shared across different owners.",
      );
    }
    const { action, list } = uses[0]!;
    const rollIndex = expressionIndexes.get(action.expressionId);
    const rollEnv = rollEnvironments.get(action.expressionId);
    const roll = rollIndex === undefined ? undefined : compiled[rollIndex];
    if (rollEnv === undefined || roll === undefined) {
      return scopeDiagnostic(
        "missing_reference",
        expr.id,
        "The roll this outcome describes does not compile.",
      );
    }
    if (expr.resultType !== (list === "outcomes" ? "boolean" : "number")) {
      return scopeDiagnostic(
        "invalid_expression",
        expr.id,
        list === "outcomes" ? "An outcome condition must be true or false." : "A detail must be a number.",
      );
    }
    const result = compileExpression(expr.source, {
      env: {
        ...rollEnv,
        roll: { total: "number" },
        ...(action.target ? { target: commonTargetFields(action.target, entityEnvironments) } : {}),
      },
      resultType: expr.resultType,
      context: "outcome",
      rolledGroups: namedGroups(roll.ast),
      fallback: expr.fallback,
    });
    if (!result.ok) {
      wrong.push(...result.diagnostics.map((d) => ({ ...d, path: expr.id })));
      continue;
    }
    compiled[expressionIndex] = result.value;
  }
  if (wrong.length > 0) return { ok: false, diagnostics: wrong };
  for (const { action, path } of describedActions) {
    const env = rollEnvironments.get(action.expressionId);
    if (env === undefined) continue;
    for (const placeholder of outputPlaceholders(action.outputTemplate)) {
      const problem = placeholderProblem(placeholder, action, env);
      if (problem !== null) return scopeDiagnostic("invalid_expression", `${path}/outputTemplate`, problem);
    }
  }

  const problem = checkComputedFields(document, compiled, entityEnvironments, validationTargets);
  if (problem !== null) return problem;
  return packageOf(document, opts, compiled, validationTargets);
}

/** Assembles, checks and signs the package of a compiled document. */
function packageOf(
  document: SystemDocumentV1,
  opts: CompileDocumentOpts,
  compiled: CompiledExpressionBody[],
  validationTargets: ReadonlyMap<string, string>,
): CompileResult<SystemPackageV1> {
  const unsigned: UnsignedSystemPackageV1 = {
    schemaVersion: document.schemaVersion,
    systemId: opts.systemId,
    versionId: opts.versionId,
    semanticVersion: opts.semanticVersion,
    name: document.metadata.name,
    description: document.metadata.description,
    language: document.metadata.language,
    defaultDice: document.metadata.defaultDice,
    ...(document.metadata.presentation === undefined ? {} : { presentation: document.metadata.presentation }),
    entities: document.entities.map((entity) => ({
      ...entity,
      fields: entity.fields.map((field) => fieldWithDatasetOptions(field, document.referenceData)),
    })),
    ...(document.dice === undefined ? {} : { dice: document.dice }),
    ...(document.decks === undefined ? {} : { decks: document.decks }),
    referenceData: document.referenceData,
    sheets: document.sheets,
    expressions: compiled.map((b, i) => ({ id: document.expressions[i]!.id, ...b })),
    actions: document.actions,
    validations: document.validations.map((validation) => ({
      ...validation,
      targetEntityId: validationTargets.get(validation.id)!,
    })),
    templates: document.templates.map((template) => ({
      ...template,
      fields: template.fields.map((field) => fieldWithDatasetOptions(field, document.referenceData)),
    })),
    slots: document.slots,
    effectiveLimits: {
      expressionBytes: PACKAGE_LIMITS.expressionBytes,
      expressionAstNodes: PACKAGE_LIMITS.expressionAstNodes,
      expressionAstDepth: PACKAGE_LIMITS.expressionAstDepth,
      sheetEvaluationNodes: PACKAGE_LIMITS.sheetEvaluationNodes,
      dicePerRoll: PACKAGE_LIMITS.dicePerRoll,
      sidesPerDie: PACKAGE_LIMITS.sidesPerDie,
    },
  };

  const pushErrors = validatePushPolicies(unsigned);
  if (pushErrors.length) return { ok: false, diagnostics: pushErrors };
  const signed = signSystemPackage(unsigned);
  // A package is larger than its document (compiled formulas, resolved choice
  // options). An oversized one could be published but never imported again.
  const packageBytes = new TextEncoder().encode(JSON.stringify(signed)).length;
  if (packageBytes > PACKAGE_LIMITS.encodedBytes) {
    return scopeDiagnostic(
      "limit_exceeded",
      "",
      `The compiled system needs ${packageBytes} bytes; the limit is ${PACKAGE_LIMITS.encodedBytes}.`,
    );
  }
  return { ok: true, value: signed };
}

/** Fields every set defines with the same type. */
function commonFields(
  sets: ReadonlyArray<Record<string, FieldBindingType>>,
): Record<string, FieldBindingType> {
  const [first, ...rest] = sets;
  return Object.fromEntries(
    Object.entries(first ?? {}).filter(([id, type]) => rest.every((fields) => fields[id] === type)),
  );
}

/** Roll actions that share one formula must agree on everything the formula and its outcomes read. */
function sameRollContract(left: RollAction, right: RollAction): boolean {
  const contract = (action: RollAction) =>
    JSON.stringify([
      action.inputs.map(({ id, valueType }) => [id, valueType]),
      action.target ?? null,
      action.respondsTo ?? false,
      (action.outcomes ?? []).map((entry) => entry.expressionId),
      (action.details ?? []).map((entry) => entry.expressionId),
    ]);
  return contract(left) === contract(right);
}

/** Fields every possible target entity defines with the same type. */
function commonTargetFields(
  target: { entityId: string; otherEntityIds?: readonly string[] },
  environments: ReadonlyMap<string, ExpressionCompileEnv>,
): Record<string, FieldBindingType> {
  const [first, ...rest] = targetEntityIds(target).map((id) => environments.get(id)?.fields ?? {});
  const common = { ...first };
  for (const fields of rest)
    for (const id of Object.keys(common)) if (common[id] !== fields[id]) delete common[id];
  return common;
}
