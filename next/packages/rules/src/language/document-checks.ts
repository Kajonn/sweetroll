import { fieldWithDatasetOptions, validateDataset } from "../package/reference-data.ts";
import { presetProblem } from "../engine/presets.ts";
import { PACKAGE_LIMITS } from "../package/limits.ts";
import type { SystemDocumentV1 } from "../package/schema/index.ts";
import type { CompileResult, CompiledExpressionBody } from "./compile.ts";
import { dataObservationCost } from "./data.ts";
import { computedAggregateCost } from "./slots.ts";
import type { ExpressionCompileEnv } from "./typecheck.ts";

// Checks of a system document that do not compile expressions: datasets,
// choice defaults, presets and sheet references before compiling, and
// computed-field cycles and observation cost after.

export function scopeDiagnostic(code: string, path: string, message: string): CompileResult<never> {
  return { ok: false, diagnostics: [{ code, path, message }] };
}

/**
 * Checks reference data, choice defaults, presets and sheet references.
 * Returns the entity each sheet-placed action targets.
 */
export function checkSheetsAndData(document: SystemDocumentV1): CompileResult<Map<string, string>> {
  const invalidData = document.referenceData.flatMap((dataset, index) =>
    validateDataset(dataset, `/referenceData/${index}`),
  );
  if (invalidData.length > 0) return { ok: false, diagnostics: invalidData };
  for (const owner of [...document.entities, ...document.templates]) {
    for (const field of owner.fields) {
      if ((field.kind !== "singleChoice" && field.kind !== "multiChoice") || field.optionsFrom === undefined)
        continue;
      const resolved = fieldWithDatasetOptions(field, document.referenceData);
      const defaults = Array.isArray(field.default)
        ? field.default
        : field.default === null
          ? []
          : [field.default];
      if (
        resolved === field ||
        !("options" in resolved) ||
        defaults.some((id) => !resolved.options.some((option) => option.id === id))
      ) {
        return scopeDiagnostic(
          "invalid_expression",
          `${owner.id}.${field.id}`,
          "Choice defaults must belong to the selected dataset.",
        );
      }
    }
  }
  for (const [entityIndex, entity] of document.entities.entries()) {
    const problem = presetProblem(entity, document.referenceData);
    if (problem !== null)
      return scopeDiagnostic("invalid_expression", `/entities/${entityIndex}/presetsFrom`, problem);
  }
  const entityFields = new Map(
    document.entities.map((entity) => [entity.id, new Map(entity.fields.map((field) => [field.id, field]))]),
  );

  const actionsById = new Map(document.actions.map((action) => [action.id, action]));
  const actionTargets = new Map<string, string>();
  // Design 6.3: a section or element shows while a boolean field is true.
  const isCondition = (entityId: string, fieldId: string | undefined) => {
    if (fieldId === undefined) return true;
    const field = entityFields.get(entityId)?.get(fieldId);
    return field?.kind === "boolean" || (field?.kind === "computed" && field.valueType === "boolean");
  };
  for (const [sheetIndex, sheet] of document.sheets.entries()) {
    for (const [sectionIndex, section] of sheet.sections.entries()) {
      if (!isCondition(sheet.targetEntityId, section.visibleWhen)) {
        return scopeDiagnostic(
          "invalid_expression",
          `/sheets/${sheetIndex}/sections/${sectionIndex}/visibleWhen`,
          "Show the section by a true or false field of the sheet's entity.",
        );
      }
      for (const [elementIndex, element] of section.elements.entries()) {
        const path = `/sheets/${sheetIndex}/sections/${sectionIndex}/elements/${elementIndex}`;
        if (!isCondition(sheet.targetEntityId, element.visibleWhen)) {
          return scopeDiagnostic(
            "invalid_expression",
            `${path}/visibleWhen`,
            "Show the element by a true or false field of the sheet's entity.",
          );
        }
        if (element.kind === "field" && !entityFields.get(sheet.targetEntityId)?.has(element.fieldId)) {
          return scopeDiagnostic(
            "missing_reference",
            `${path}/fieldId`,
            "Field does not belong to the sheet target entity.",
          );
        }
        if (
          element.kind === "resource" &&
          entityFields.get(sheet.targetEntityId)?.get(element.resourceId)?.kind !== "resource"
        ) {
          return scopeDiagnostic(
            "missing_reference",
            `${path}/resourceId`,
            "Resource does not belong to the sheet target entity.",
          );
        }
        if (element.kind === "action") {
          const action = actionsById.get(element.actionId);
          const resourceIds =
            action?.kind === "resourceBump"
              ? [action.resourceId]
              : action?.kind === "resourceBatch"
                ? action.steps.map((step) => step.resourceId)
                : [];
          if (
            resourceIds.some(
              (resourceId) => entityFields.get(sheet.targetEntityId)?.get(resourceId)?.kind !== "resource",
            )
          ) {
            return scopeDiagnostic(
              "missing_reference",
              `${path}/actionId`,
              "Action does not belong to the sheet target entity.",
            );
          }
          const priorTarget = actionTargets.get(element.actionId);
          if (priorTarget !== undefined && priorTarget !== sheet.targetEntityId) {
            return scopeDiagnostic(
              "invalid_expression",
              `${path}/actionId`,
              "Action cannot target multiple entities.",
            );
          }
          actionTargets.set(element.actionId, sheet.targetEntityId);
        }
      }
    }
  }

  return { ok: true, value: actionTargets };
}

/** Computed-field cycles and the evaluation cost of observing each entity. */
export function checkComputedFields(
  document: SystemDocumentV1,
  compiled: CompiledExpressionBody[],
  entityEnvironments: ReadonlyMap<string, ExpressionCompileEnv>,
  validationTargets: ReadonlyMap<string, string>,
): CompileResult<never> | null {
  const cycle = computedCycle(document, compiled);
  if (cycle !== undefined) {
    return scopeDiagnostic("invalid_expression", cycle, "Computed field dependency cycle detected.");
  }
  // The runtime evaluates every computed field and owned validation of an
  // entity on each observation (runtime/resolve.ts). Reject a sheet that could
  // never be observed instead of publishing it.
  const compiledById = new Map(
    document.expressions.map((expression, index) => [expression.id, compiled[index]!]),
  );
  const computedCost = computedAggregateCost(document, compiledById);
  for (const [entityIndex, entity] of document.entities.entries()) {
    const capacities = new Map(
      Object.entries(entityEnvironments.get(entity.id)?.slots ?? {}).map(([id, slot]) => [id, slot.capacity]),
    );
    const costOf = (id: string) => {
      const expression = compiledById.get(id);
      return expression === undefined
        ? 0
        : expression.cost + dataObservationCost(expression.ast, capacities, computedCost);
    };
    let cost = 0;
    for (const field of entity.fields) {
      if (field.kind === "computed") cost += costOf(field.expressionId);
      if (field.kind === "resource" && field.maxExpressionId !== undefined)
        cost += costOf(field.maxExpressionId);
    }
    for (const validation of document.validations) {
      if (validationTargets.get(validation.id) === entity.id) cost += costOf(validation.expressionId);
    }
    if (cost > PACKAGE_LIMITS.sheetEvaluationNodes) {
      return scopeDiagnostic(
        "limit_exceeded",
        `/entities/${entityIndex}/fields`,
        `Computed fields and validations of "${entity.label}" need ${cost} evaluation steps; the limit is ${PACKAGE_LIMITS.sheetEvaluationNodes}.`,
      );
    }
  }

  return null;
}

function computedCycle(document: SystemDocumentV1, compiled: CompiledExpressionBody[]): string | undefined {
  const compiledById = new Map(
    document.expressions.map((expression, index) => [expression.id, compiled[index]!]),
  );
  for (const entity of document.entities) {
    const computed = new Map(
      entity.fields.flatMap((field) => {
        const expressionId =
          field.kind === "computed"
            ? field.expressionId
            : field.kind === "resource"
              ? field.maxExpressionId
              : undefined;
        return expressionId === undefined ? [] : [[field.id, { expressionId }] as const];
      }),
    );
    const cycle = cycleInComputedFields(computed, compiledById);
    if (cycle !== undefined) return cycle;
  }
  for (const template of document.templates) {
    const computed = new Map(
      template.fields.filter((field) => field.kind === "computed").map((field) => [field.id, field]),
    );
    const cycle = cycleInComputedFields(computed, compiledById);
    if (cycle !== undefined) return cycle;
  }
  return undefined;
}

export function cycleInComputedFields(
  computed: Map<string, { expressionId: string }>,
  compiledById: Map<string, CompiledExpressionBody>,
): string | undefined {
  const visiting = new Set<string>();
  const complete = new Set<string>();
  const visit = (fieldId: string): string | undefined => {
    if (complete.has(fieldId)) return undefined;
    const field = computed.get(fieldId);
    if (field === undefined) return undefined;
    visiting.add(fieldId);
    for (const dependency of compiledById.get(field.expressionId)?.dependencies ?? []) {
      if (!computed.has(dependency)) continue;
      if (visiting.has(dependency)) return field.expressionId;
      const cycle = visit(dependency);
      if (cycle !== undefined) return cycle;
    }
    visiting.delete(fieldId);
    complete.add(fieldId);
    return undefined;
  };
  for (const fieldId of computed.keys()) {
    const cycle = visit(fieldId);
    if (cycle !== undefined) return cycle;
  }
  return undefined;
}
