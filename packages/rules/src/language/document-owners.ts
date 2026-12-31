import type { ActionV1, SystemDocumentV1, TemplateKind } from "../package/schema/index.ts";
import type { CompileResult } from "./compile.ts";
import { scopeDiagnostic } from "./document-checks.ts";
import { sheetActionOwners, validationOwner } from "./owners.ts";
import { targetEntityIds } from "./targets.ts";
import { entityFieldTypes, type ExpressionCompileEnv, type FieldBindingType } from "./typecheck.ts";

// Who owns each expression of a system document: the entity or templates a
// computed field, validation, roll or outcome belongs to. An expression
// compiles against its owners' fields.

/**
 * Character-entity fields a granted roll of a template of `kind` may read: the
 * fields shared (same id and value type) by every entity whose sheet shows a
 * slot accepting that kind. Works on documents and packages alike, so system
 * extensions can be checked against a published base package.
 */
export function grantedEntityFieldsForKind(
  rules: Pick<SystemDocumentV1, "entities" | "sheets" | "slots">,
  kind: TemplateKind,
  /** Template formulas read stored character fields only, so sheet values never depend on themselves. */
  storedOnly = false,
): Record<string, FieldBindingType> {
  const eligibleSlots = new Set(
    rules.slots.filter((slot) => slot.accepts.includes(kind)).map((slot) => slot.id),
  );
  const targets = new Set(
    rules.sheets
      .filter((sheet) =>
        sheet.sections.some((section) =>
          section.elements.some((element) => element.kind === "slot" && eligibleSlots.has(element.slotId)),
        ),
      )
      .map((sheet) => sheet.targetEntityId),
  );
  const environments = [...targets].map((id) =>
    entityFieldTypes(
      (rules.entities.find((entity) => entity.id === id)?.fields ?? []).filter(
        (field) => !storedOnly || field.kind !== "computed",
      ),
    ),
  );
  const common = { ...(environments[0] ?? {}) };
  for (const fields of environments.slice(1)) {
    for (const id of Object.keys(common)) {
      if (common[id] !== fields[id]) delete common[id];
    }
  }
  return common;
}

export type RollAction = Extract<ActionV1, { kind: "roll" }>;

/** One outcome band or detail of a roll action. */
export type OutcomeUse = {
  action: RollAction;
  actionPath: string;
  list: "outcomes" | "details";
  path: string;
};

export type ExpressionOwners = {
  computedOwners: Map<string, Set<string>>;
  templateEnvironments: Map<string, ExpressionCompileEnv>;
  storedEntityFields: Map<string, Record<string, FieldBindingType>>;
  grantedEntityFields: Map<string, Record<string, FieldBindingType>>;
  validationOwners: Map<string, Set<string>>;
  validationTargets: Map<string, string>;
  rollActions: Map<string, RollAction[]>;
  templateRollActions: Map<string, Array<{ templateId: string; action: RollAction }>>;
  outcomeUses: Map<string, OutcomeUse[]>;
  describedActions: Array<{ action: RollAction; path: string }>;
};

export function expressionOwners(
  document: SystemDocumentV1,
  entityEnvironments: ReadonlyMap<string, ExpressionCompileEnv>,
): CompileResult<ExpressionOwners> {
  const computedOwners = new Map<string, Set<string>>();
  for (const entity of document.entities) {
    for (const field of entity.fields) {
      if (field.kind === "computed") addOwner(computedOwners, field.expressionId, entity.id);
      if (field.kind === "resource" && field.maxExpressionId !== undefined) {
        const formula = document.expressions.find((expression) => expression.id === field.maxExpressionId);
        if (formula?.context !== "computed" || formula.resultType !== "number") {
          return scopeDiagnostic(
            "invalid_expression",
            field.maxExpressionId,
            "A resource maximum requires a computed numeric expression.",
          );
        }
        addOwner(computedOwners, field.maxExpressionId, entity.id);
      }
    }
  }
  // Dynamic sheet objects: template computed fields and granted roll actions
  // reference the same global expression pool. Several templates may share one
  // expression (design 6.4): it compiles against the fields every
  // owning template defines with the same type. Entities keep one owner.
  const templates = document.templates;
  const templateEnvironments = new Map<string, ExpressionCompileEnv>();
  for (const template of templates) {
    templateEnvironments.set(template.id, {
      fields: {},
      item: entityFieldTypes(template.fields),
      inputs: {},
    });
    for (const field of template.fields) {
      if (field.kind === "computed") addOwner(computedOwners, field.expressionId, template.id);
      if (field.kind === "resource" && field.maxExpressionId !== undefined) {
        const formula = document.expressions.find((expression) => expression.id === field.maxExpressionId);
        if (formula?.context !== "computed" || formula.resultType !== "number") {
          return scopeDiagnostic(
            "invalid_expression",
            field.maxExpressionId,
            "A resource maximum requires a computed numeric expression.",
          );
        }
        addOwner(computedOwners, field.maxExpressionId, template.id);
      }
    }
  }
  const storedEntityFields = new Map(
    templates.map((template) => [template.id, grantedEntityFieldsForKind(document, template.kind, true)]),
  );
  // A granted roll runs on the character carrying its entry. Only fields
  // present on every entity that can display this template's slot are safe to
  // reference; a template may be used by more than one sheet/entity.
  const grantedEntityFields = new Map<string, Record<string, FieldBindingType>>();
  for (const template of templates) {
    grantedEntityFields.set(template.id, grantedEntityFieldsForKind(document, template.kind));
  }
  const validationOwners = new Map<string, Set<string>>();
  const actionOwners = sheetActionOwners(document);
  const validationTargets = new Map<string, string>();
  for (const validation of document.validations) {
    const owner = validationOwner(document, validation, actionOwners);
    if (owner === undefined) {
      return scopeDiagnostic(
        "missing_reference",
        `/validations/${document.validations.indexOf(validation)}/targetId`,
        "Select the entity that owns this validation target.",
      );
    }
    validationTargets.set(validation.id, owner);
    addOwner(validationOwners, validation.expressionId, owner);
  }
  const rollActions = new Map<string, RollAction[]>();
  for (const action of document.actions) {
    if (action.kind !== "roll") continue;
    const actions = rollActions.get(action.expressionId) ?? [];
    actions.push(action);
    rollActions.set(action.expressionId, actions);
  }
  const templateRollActions: ExpressionOwners["templateRollActions"] = new Map();
  for (const template of templates) {
    for (const action of template.grantedActions) {
      if (action.kind !== "roll") continue;
      const actions = templateRollActions.get(action.expressionId) ?? [];
      actions.push({ templateId: template.id, action });
      templateRollActions.set(action.expressionId, actions);
    }
  }

  // Outcome bands and details describe one roll action; they compile after it,
  // with the same fields and inputs plus the finished roll.
  const outcomeUses = new Map<string, OutcomeUse[]>();
  const describedActions: ExpressionOwners["describedActions"] = [
    ...document.actions.flatMap((action, index) =>
      action.kind === "roll" ? [{ action, path: `/actions/${index}` }] : [],
    ),
    ...templates.flatMap((template, templateIndex) =>
      template.grantedActions.flatMap((action, index) =>
        action.kind === "roll"
          ? [{ action, path: `/templates/${templateIndex}/grantedActions/${index}` }]
          : [],
      ),
    ),
  ];
  for (const { action, path } of describedActions) {
    if (action.target && !targetEntityIds(action.target).every((id) => entityEnvironments.has(id))) {
      return scopeDiagnostic(
        "missing_reference",
        `${path}/target/entityId`,
        "Select an existing target entity.",
      );
    }
    if ((action.target || action.respondsTo) && "nominal" in action && action.nominal === true) {
      return scopeDiagnostic(
        "invalid_expression",
        path,
        "A nominal action cannot use a campaign roll context.",
      );
    }
    for (const list of ["outcomes", "details"] as const) {
      for (const [index, entry] of (action[list] ?? []).entries()) {
        const uses = outcomeUses.get(entry.expressionId) ?? [];
        uses.push({ action, actionPath: path, list, path: `${path}/${list}/${index}/expressionId` });
        outcomeUses.set(entry.expressionId, uses);
      }
    }
  }
  return {
    ok: true,
    value: {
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
    },
  };
}

function addOwner(owners: Map<string, Set<string>>, expressionId: string, owner: string): void {
  const expressionOwners = owners.get(expressionId) ?? new Set<string>();
  expressionOwners.add(owner);
  owners.set(expressionId, expressionOwners);
}
