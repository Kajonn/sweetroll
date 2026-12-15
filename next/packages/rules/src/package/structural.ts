import { sheetActionOwners, validationOwner } from "../language/owners.ts";
import { fieldWithDatasetOptions, validateDataset } from "./reference-data.ts";
import { validatePushPolicies } from "../language/push-policy.ts";
import { children, namedGroups, validateDiceGroups } from "../language/groups.ts";
import { Buffer } from "node:buffer";

import { PACKAGE_LIMITS } from "./limits.ts";
import type { PackageDiagnostic } from "./diagnostics.ts";
import type { ExpressionAstV1, SystemDocumentV1, SystemPackageV1 } from "./schema/index.ts";

type StructuralValue = SystemDocumentV1 | SystemPackageV1;

export function validateDocumentStructure(value: SystemDocumentV1, extension = false): PackageDiagnostic[] {
  return validateStructure(value, "", extension);
}

export function validatePackageStructure(
  value: SystemPackageV1,
  prefix = "",
  extension = false,
): PackageDiagnostic[] {
  return validateStructure(value, prefix, extension);
}

export function preflightPackageAstLimits(value: unknown, prefix = ""): PackageDiagnostic[] {
  try {
    if (!isObject(value) || !Array.isArray(value.expressions)) return [];
    const diagnostics: PackageDiagnostic[] = [];
    for (const [expressionIndex, expression] of value.expressions.entries()) {
      if (!isObject(expression)) continue;
      if (!isObject(expression.ast)) return [];
      const exceeded = preflightAst(expression.ast);
      if (exceeded === "invalid") return [];
      if (exceeded === null) continue;
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/expressions/${expressionIndex}/ast`,
        message:
          exceeded === "nodes"
            ? `Expression AST exceeds ${PACKAGE_LIMITS.expressionAstNodes} nodes.`
            : `Expression AST exceeds depth ${PACKAGE_LIMITS.expressionAstDepth}.`,
      });
    }
    return diagnostics;
  } catch {
    return [];
  }
}

export function preflightExportAstLimits(value: unknown): PackageDiagnostic[] {
  try {
    if (!isObject(value)) return [];
    return preflightPackageAstLimits(value.package, "/package");
  } catch {
    return [];
  }
}

function validateStructure(value: StructuralValue, prefix: string, extension: boolean): PackageDiagnostic[] {
  const budgetDiagnostics = validateBudgets(value, prefix, extension);
  if (budgetDiagnostics.length > 0) return budgetDiagnostics;

  const diagnostics: PackageDiagnostic[] = validatePushPolicies(value);
  const definitionIds = new Set<string>();
  const entityIds = new Set<string>();
  const resourceIds = new Set<string>();
  const expressionIds = new Set<string>();
  const actionIds = new Set<string>();

  const collectId = (id: string, path: string, ids = definitionIds): void => {
    if (ids.has(id)) {
      diagnostics.push({
        code: "duplicate_definition_id",
        path: prefix + path,
        message: "Definition ID must be unique.",
      });
    } else {
      ids.add(id);
    }
  };
  type OutcomeLists = { outcomes?: { id: string }[]; details?: { id: string }[] };
  // Outcome and detail IDs are scoped to their action, like action inputs.
  const collectOutcomeIds = (action: OutcomeLists, actionPath: string): void => {
    for (const list of ["outcomes", "details"] as const) {
      const ids = new Set<string>();
      (action[list] ?? []).forEach((entry, index) => {
        collectId(entry.id, `${actionPath}/${list}/${index}/id`, ids);
      });
    }
  };

  value.entities.forEach((entity, entityIndex) => {
    const entityPath = `/entities/${entityIndex}`;
    collectId(entity.id, `${entityPath}/id`);
    entityIds.add(entity.id);
    const fieldIds = new Set<string>();
    entity.fields.forEach((field, fieldIndex) => {
      const fieldPath = `${entityPath}/fields/${fieldIndex}`;
      collectId(field.id, `${fieldPath}/id`, fieldIds);
      if (field.kind === "resource") resourceIds.add(field.id);
      if (field.kind === "singleChoice" || field.kind === "multiChoice") {
        const optionIds = new Set<string>();
        field.options.forEach((option, optionIndex) => {
          collectId(option.id, `${fieldPath}/options/${optionIndex}/id`, optionIds);
        });
      }
    });
  });

  value.dice?.forEach((die, index) => {
    collectId(die.id, `/dice/${index}/id`);
  });
  const deckIds = new Set<string>();
  value.decks?.forEach((deck, index) => {
    collectId(deck.id, `/decks/${index}/id`);
    deckIds.add(deck.id);
  });

  value.referenceData.forEach((dataSet, dataSetIndex) => {
    const dataSetPath = `/referenceData/${dataSetIndex}`;
    collectId(dataSet.id, `${dataSetPath}/id`);
    if ("effectiveLimits" in value) diagnostics.push(...validateDataset(dataSet, prefix + dataSetPath));
    const recordIds = new Set<string>();
    dataSet.records.forEach((record, recordIndex) => {
      collectId(record.id, `${dataSetPath}/records/${recordIndex}/id`, recordIds);
    });
  });

  value.sheets.forEach((sheet, sheetIndex) => {
    const sheetPath = `/sheets/${sheetIndex}`;
    collectId(sheet.id, `${sheetPath}/id`);
    sheet.sections.forEach((section, sectionIndex) => {
      const sectionPath = `${sheetPath}/sections/${sectionIndex}`;
      collectId(section.id, `${sectionPath}/id`);
      section.elements.forEach((element, elementIndex) => {
        collectId(element.id, `${sectionPath}/elements/${elementIndex}/id`);
      });
    });
  });

  value.expressions.forEach((expression, expressionIndex) => {
    collectId(expression.id, `/expressions/${expressionIndex}/id`);
    expressionIds.add(expression.id);
  });

  value.actions.forEach((action, actionIndex) => {
    const actionPath = `/actions/${actionIndex}`;
    collectId(action.id, `${actionPath}/id`);
    actionIds.add(action.id);
    if (action.kind === "roll") {
      const inputIds = new Set<string>();
      action.inputs.forEach((input, inputIndex) => {
        collectId(input.id, `${actionPath}/inputs/${inputIndex}/id`, inputIds);
      });
      collectOutcomeIds(action, actionPath);
    }
  });

  value.validations.forEach((validation, validationIndex) => {
    collectId(validation.id, `/validations/${validationIndex}/id`);
  });

  const templates = value.templates;
  const slots = value.slots;
  const slotIds = new Set<string>();

  templates.forEach((template, templateIndex) => {
    const templatePath = `/templates/${templateIndex}`;
    collectId(template.id, `${templatePath}/id`);
    const fieldIds = new Set<string>();
    const grantedIds = new Set<string>();
    template.fields.forEach((field, fieldIndex) => {
      const fieldPath = `${templatePath}/fields/${fieldIndex}`;
      collectId(field.id, `${fieldPath}/id`, fieldIds);
      if (field.kind === "singleChoice" || field.kind === "multiChoice") {
        const optionIds = new Set<string>();
        field.options.forEach((option, optionIndex) => {
          collectId(option.id, `${fieldPath}/options/${optionIndex}/id`, optionIds);
        });
      }
    });
    (template.grantedActions ?? []).forEach((action, actionIndex) => {
      const actionPath = `${templatePath}/grantedActions/${actionIndex}`;
      collectId(action.id, `${actionPath}/id`, grantedIds);
      if (action.kind === "roll") {
        const inputIds = new Set<string>();
        action.inputs.forEach((input, inputIndex) => {
          collectId(input.id, `${actionPath}/inputs/${inputIndex}/id`, inputIds);
        });
        collectOutcomeIds(action, actionPath);
      }
    });
  });

  slots.forEach((slot, slotIndex) => {
    collectId(slot.id, `/slots/${slotIndex}/id`);
    slotIds.add(slot.id);
  });

  const missing = (exists: boolean, path: string): void => {
    if (!exists) {
      diagnostics.push({
        code: "missing_reference",
        path: prefix + path,
        message: "Referenced definition does not exist.",
      });
    }
  };
  const missingOutcomeExpressions = (
    action: { outcomes?: { expressionId: string }[]; details?: { expressionId: string }[] },
    actionPath: string,
  ): void => {
    for (const list of ["outcomes", "details"] as const) {
      (action[list] ?? []).forEach((entry, index) => {
        missing(expressionIds.has(entry.expressionId), `${actionPath}/${list}/${index}/expressionId`);
      });
    }
  };

  const validateFieldData = (
    field: SystemDocumentV1["entities"][number]["fields"][number],
    path: string,
    template: boolean,
  ) => {
    if (field.kind === "resource" && field.maxExpressionId !== undefined) {
      // Design 6.4 (SRD gaps S11): a template resource may have a calculated maximum; extension templates may not.
      missing(
        !(template && extension) && expressionIds.has(field.maxExpressionId),
        `${path}/maxExpressionId`,
      );
    }
    if (
      extension ||
      (field.kind !== "singleChoice" && field.kind !== "multiChoice") ||
      field.optionsFrom === undefined
    )
      return;
    const dataset = value.referenceData.find((table) => table.id === field.optionsFrom);
    missing(dataset !== undefined, `${path}/optionsFrom`);
    if (dataset === undefined) return;
    const options = new Set(dataset.records.map((record) => record.id));
    const defaults = Array.isArray(field.default)
      ? field.default
      : field.default === null
        ? []
        : [field.default];
    if ("effectiveLimits" in value)
      missing(
        defaults.every((id) => options.has(id)),
        `${path}/default`,
      );
    const materialized = fieldWithDatasetOptions(field, value.referenceData);
    if (
      "effectiveLimits" in value &&
      "options" in materialized &&
      (materialized.options.length !== field.options.length ||
        materialized.options.some(
          (option, i) => option.id !== field.options[i]?.id || option.label !== field.options[i]?.label,
        ))
    ) {
      diagnostics.push({
        code: "invalid_schema",
        path: prefix + `${path}/options`,
        message: "Published options must match the referenced dataset.",
      });
    }
  };

  value.entities.forEach((entity, entityIndex) => {
    entity.fields.forEach((field, fieldIndex) => {
      validateFieldData(field, `/entities/${entityIndex}/fields/${fieldIndex}`, false);
      if (field.kind === "computed") {
        missing(
          expressionIds.has(field.expressionId),
          `/entities/${entityIndex}/fields/${fieldIndex}/expressionId`,
        );
      }
    });
  });

  value.sheets.forEach((sheet, sheetIndex) => {
    const sheetPath = `/sheets/${sheetIndex}`;
    missing(entityIds.has(sheet.targetEntityId), `${sheetPath}/targetEntityId`);
    const fields =
      value.entities.find((entity) => entity.id === sheet.targetEntityId)?.fields ??
      value.entities.flatMap((entity) => entity.fields);
    sheet.sections.forEach((section, sectionIndex) => {
      section.elements.forEach((element, elementIndex) => {
        const elementPath = `${sheetPath}/sections/${sectionIndex}/elements/${elementIndex}`;
        if (element.kind === "field") {
          missing(
            fields.some((field) => field.id === element.fieldId),
            `${elementPath}/fieldId`,
          );
        } else if (element.kind === "resource") {
          missing(
            fields.some((field) => field.kind === "resource" && field.id === element.resourceId),
            `${elementPath}/resourceId`,
          );
        } else if (element.kind === "action") {
          missing(actionIds.has(element.actionId), `${elementPath}/actionId`);
        } else {
          // Forward-compatible slot branch: the `slot` sheet-element kind
          // lands in Task 6. Unknown element kinds are ignored; a slot
          // element must reference a defined slot.
          const maybeSlot = element as { kind: string; slotId?: unknown };
          if (maybeSlot.kind === "slot") {
            missing(
              typeof maybeSlot.slotId === "string" && slotIds.has(maybeSlot.slotId),
              `${elementPath}/slotId`,
            );
          }
        }
      });
    });
  });

  // A deck's cards are the records of one dataset (design 6.4, C13).
  value.decks?.forEach((deck, index) => {
    const dataset = value.referenceData.find((candidate) => candidate.id === deck.datasetId);
    missing(dataset !== undefined, `/decks/${index}/datasetId`);
    if (
      dataset !== undefined &&
      (dataset.records.length < 1 || dataset.records.length > PACKAGE_LIMITS.cardsPerDeck)
    ) {
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/decks/${index}/datasetId`,
        message: `A deck needs between 1 and ${PACKAGE_LIMITS.cardsPerDeck} cards.`,
      });
    }
  });

  value.actions.forEach((action, actionIndex) => {
    if (action.kind === "roll") {
      missing(expressionIds.has(action.expressionId), `/actions/${actionIndex}/expressionId`);
      missingOutcomeExpressions(action, `/actions/${actionIndex}`);
    } else if (action.kind === "draw" || action.kind === "shuffle") {
      missing(deckIds.has(action.deckId), `/actions/${actionIndex}/deckId`);
    } else if (action.kind === "resourceBatch") {
      action.steps.forEach((step, stepIndex) => {
        missing(resourceIds.has(step.resourceId), `/actions/${actionIndex}/steps/${stepIndex}/resourceId`);
      });
    } else {
      missing(resourceIds.has(action.resourceId), `/actions/${actionIndex}/resourceId`);
    }
  });

  const actionOwners = sheetActionOwners(value);
  value.validations.forEach((validation, validationIndex) => {
    missing(expressionIds.has(validation.expressionId), `/validations/${validationIndex}/expressionId`);
    missing(
      validationOwner(value, validation, actionOwners) !== undefined,
      `/validations/${validationIndex}/targetId`,
    );
  });

  templates.forEach((template, templateIndex) => {
    const templatePath = `/templates/${templateIndex}`;
    const templateResourceIds = new Set<string>();
    for (const field of template.fields) {
      if (field.kind === "resource") templateResourceIds.add(field.id);
    }
    (template.quantityFields ?? []).forEach((fieldId, index) => {
      const field = template.fields.find((candidate) => candidate.id === fieldId);
      if (field?.kind !== "integer" && field?.kind !== "decimal") {
        diagnostics.push({
          code: "missing_reference",
          path: `${prefix}${templatePath}/quantityFields/${index}`,
          message: "A per-quantity field must be a number field of this template.",
        });
      }
    });
    template.fields.forEach((field, fieldIndex) => {
      validateFieldData(field, `${templatePath}/fields/${fieldIndex}`, true);
      if (field.kind === "computed") {
        missing(expressionIds.has(field.expressionId), `${templatePath}/fields/${fieldIndex}/expressionId`);
      }
    });
    (template.grantedActions ?? []).forEach((action, actionIndex) => {
      const actionPath = `${templatePath}/grantedActions/${actionIndex}`;
      if (action.kind === "roll") {
        missing(expressionIds.has(action.expressionId), `${actionPath}/expressionId`);
        missingOutcomeExpressions(action, actionPath);
      } else {
        missing(templateResourceIds.has(action.resourceId), `${actionPath}/resourceId`);
      }
    });
  });

  return diagnostics;
}

function validateBudgets(value: StructuralValue, prefix: string, extension: boolean): PackageDiagnostic[] {
  const diagnostics: PackageDiagnostic[] = [];
  const templates = value.templates;
  const slots = value.slots;

  if (templates.length > PACKAGE_LIMITS.templates) {
    diagnostics.push({
      code: "limit_exceeded",
      path: `${prefix}/templates`,
      message: `Document contains more than ${PACKAGE_LIMITS.templates} templates.`,
    });
  }
  if (slots.length > PACKAGE_LIMITS.slots) {
    diagnostics.push({
      code: "limit_exceeded",
      path: `${prefix}/slots`,
      message: `Document contains more than ${PACKAGE_LIMITS.slots} slots.`,
    });
  }

  let fieldCount = 0;
  for (const [entityIndex, entity] of value.entities.entries()) {
    fieldCount += entity.fields.length;
    if (fieldCount > PACKAGE_LIMITS.fields) {
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/entities/${entityIndex}/fields`,
        message: `Document contains more than ${PACKAGE_LIMITS.fields} fields.`,
      });
      break;
    }
  }

  // Template fields share the global 512-field budget with entity fields.
  // The guard on templateFieldTotal keeps entity-only overflows reporting
  // exactly the pre-existing diagnostic.
  let templateFieldTotal = 0;
  for (const [templateIndex, template] of templates.entries()) {
    templateFieldTotal += template.fields.length;
    if (templateFieldTotal > 0 && fieldCount + templateFieldTotal > PACKAGE_LIMITS.templateFields) {
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/templates/${templateIndex}/fields`,
        message: `Document contains more than ${PACKAGE_LIMITS.templateFields} fields (entities and templates combined).`,
      });
      break;
    }
  }

  // Template granted actions share the global 256-action budget with actions.
  const actionCount = value.actions.length;
  let grantedTotal = 0;
  for (const [templateIndex, template] of templates.entries()) {
    grantedTotal += (template.grantedActions ?? []).length;
    if (grantedTotal > 0 && actionCount + grantedTotal > PACKAGE_LIMITS.grantedActions) {
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/templates/${templateIndex}/grantedActions`,
        message: `Document contains more than ${PACKAGE_LIMITS.grantedActions} actions (entity and granted actions combined).`,
      });
      break;
    }
  }

  let elementCount = 0;
  outer: for (const [sheetIndex, sheet] of value.sheets.entries()) {
    for (const [sectionIndex, section] of sheet.sections.entries()) {
      elementCount += section.elements.length;
      if (elementCount > PACKAGE_LIMITS.sheetElements) {
        diagnostics.push({
          code: "limit_exceeded",
          path: `${prefix}/sheets/${sheetIndex}/sections/${sectionIndex}/elements`,
          message: `Document contains more than ${PACKAGE_LIMITS.sheetElements} sheet elements.`,
        });
        break outer;
      }
    }
  }

  if ("effectiveLimits" in value) {
    validatePackageBudgets(value, prefix, diagnostics, extension);
  } else {
    value.expressions.forEach((expression, expressionIndex) => {
      if (Buffer.byteLength(expression.source, "utf8") > PACKAGE_LIMITS.expressionBytes) {
        diagnostics.push({
          code: "limit_exceeded",
          path: `${prefix}/expressions/${expressionIndex}/source`,
          message: `Expression source exceeds ${PACKAGE_LIMITS.expressionBytes} bytes.`,
        });
      }
    });
  }
  return diagnostics;
}

function validatePackageBudgets(
  value: SystemPackageV1,
  prefix: string,
  diagnostics: PackageDiagnostic[],
  extension: boolean,
): void {
  const ceilings = {
    expressionBytes: PACKAGE_LIMITS.expressionBytes,
    expressionAstNodes: PACKAGE_LIMITS.expressionAstNodes,
    expressionAstDepth: PACKAGE_LIMITS.expressionAstDepth,
    sheetEvaluationNodes: PACKAGE_LIMITS.sheetEvaluationNodes,
    dicePerRoll: PACKAGE_LIMITS.dicePerRoll,
    sidesPerDie: PACKAGE_LIMITS.sidesPerDie,
  } as const;
  for (const key of Object.keys(ceilings) as (keyof typeof ceilings)[]) {
    if (value.effectiveLimits[key] > ceilings[key]) {
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/effectiveLimits/${key}`,
        message: "Effective limit exceeds the platform ceiling.",
      });
    }
  }

  // An outcome expression may read the named groups of the roll it describes.
  const asts = new Map(value.expressions.map((expression) => [expression.id, expression.ast]));
  const rolledBy = new Map<string, string[]>();
  const describedActions = [
    ...value.actions,
    ...value.templates.flatMap((template) => template.grantedActions),
  ];
  for (const action of describedActions) {
    if (action.kind !== "roll") continue;
    const roll = asts.get(action.expressionId);
    const groups = roll === undefined ? [] : namedGroups(roll);
    for (const entry of [...(action.outcomes ?? []), ...(action.details ?? [])])
      rolledBy.set(entry.expressionId, groups);
  }

  const customDice = extension ? undefined : new Set(value.dice?.map((die) => die.id));
  value.expressions.forEach((expression, expressionIndex) => {
    const path = `${prefix}/expressions/${expressionIndex}/ast`;
    diagnostics.push(
      ...validateDiceGroups(expression.ast, rolledBy.get(expression.id), customDice).map((diagnostic) => ({
        ...diagnostic,
        path,
      })),
    );
    const { depth, nodes } = measureAst(expression.ast);
    if (nodes > PACKAGE_LIMITS.expressionAstNodes) {
      diagnostics.push({
        code: "limit_exceeded",
        path,
        message: `Expression AST exceeds ${PACKAGE_LIMITS.expressionAstNodes} nodes.`,
      });
    }
    if (depth > PACKAGE_LIMITS.expressionAstDepth) {
      diagnostics.push({
        code: "limit_exceeded",
        path,
        message: `Expression AST exceeds depth ${PACKAGE_LIMITS.expressionAstDepth}.`,
      });
    }
  });
}

function measureAst(root: ExpressionAstV1): { depth: number; nodes: number } {
  const pending: { node: ExpressionAstV1; depth: number }[] = [{ node: root, depth: 1 }];
  let depth = 0;
  let nodes = 0;
  while (pending.length > 0) {
    const current = pending.pop()!;
    nodes += 1;
    depth = Math.max(depth, current.depth);
    const childDepth = current.depth + 1;
    for (const node of children(current.node)) pending.push({ node, depth: childDepth });
  }
  return { depth, nodes };
}

function preflightAst(root: Record<string, unknown>): "depth" | "invalid" | "nodes" | null {
  const pending: { node: unknown; depth: number }[] = [{ node: root, depth: 1 }];
  let nodes = 0;
  let nextIndex = 0;
  while (nextIndex < pending.length) {
    const current = pending[nextIndex++]!;
    if (current.depth > PACKAGE_LIMITS.expressionAstDepth) return "depth";
    nodes += 1;
    if (nodes > PACKAGE_LIMITS.expressionAstNodes) return "nodes";
    if (!isObject(current.node) || !isLocallyValidAstNode(current.node)) return "invalid";

    const childDepth = current.depth + 1;
    for (const node of children(current.node as ExpressionAstV1)) pending.push({ node, depth: childDepth });
  }
  return null;
}

function isLocallyValidAstNode(node: Record<string, unknown>): boolean {
  switch (node.kind) {
    case "numberLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && isFiniteNumber(node.value);
    case "stringLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && typeof node.value === "string";
    case "booleanLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && typeof node.value === "boolean";
    case "reference":
      return (
        hasOnlyKeys(node, ["kind", "scope", "id"], ["part"]) &&
        (node.scope === "fields" ||
          node.scope === "inputs" ||
          node.scope === "item" ||
          node.scope === "roll" ||
          node.scope === "target" ||
          node.scope === "opposed") &&
        (node.part === undefined ||
          ((node.scope === "fields" || node.scope === "item" || node.scope === "target") &&
            (node.part === "current" || node.part === "max"))) &&
        typeof node.id === "string" &&
        /^[a-z][a-z0-9_]{0,63}$/.test(node.id)
      );
    case "unary":
      return (
        hasOnlyKeys(node, ["kind", "operator", "operand"]) &&
        (node.operator === "-" || node.operator === "!") &&
        isObject(node.operand)
      );
    case "binary":
      return (
        hasOnlyKeys(node, ["kind", "operator", "left", "right"]) &&
        typeof node.operator === "string" &&
        ["+", "-", "*", "/", "%", "==", "!=", "<", "<=", ">", ">=", "&&", "||"].includes(node.operator) &&
        isObject(node.left) &&
        isObject(node.right)
      );
    case "call":
      return (
        hasOnlyKeys(node, ["kind", "function", "arguments"], ["roundMode"]) &&
        typeof node.function === "string" &&
        [
          "min",
          "max",
          "round",
          "floor",
          "ceil",
          "abs",
          "if",
          "has",
          "lookup",
          "lookupBand",
          "sum",
          "count",
          "sumWhere",
          "countWhere",
          "maxOf",
        ].includes(node.function) &&
        Array.isArray(node.arguments) &&
        node.arguments.length <= 8 &&
        node.arguments.every(isObject) &&
        (!Object.hasOwn(node, "roundMode") ||
          node.roundMode === "nearest" ||
          node.roundMode === "down" ||
          node.roundMode === "up")
      );
    case "pool": {
      if (
        !hasOnlyKeys(node, ["kind", "source", "modifiers"], ["group", "reducer"]) ||
        !isObject(node.source) ||
        !Array.isArray(node.modifiers) ||
        node.modifiers.length > 2
      )
        return false;
      const source = node.source;
      if (source.kind === "dice") {
        if (
          !hasOnlyKeys(source, ["kind", "count", "sides"]) ||
          !isObject(source.count) ||
          !isObject(source.sides)
        )
          return false;
      } else if (source.kind === "custom") {
        if (
          !hasOnlyKeys(source, ["kind", "count", "dieId"]) ||
          !isObject(source.count) ||
          typeof source.dieId !== "string"
        )
          return false;
      } else if (
        source.kind !== "rolled" ||
        !hasOnlyKeys(source, ["kind", "groupId"]) ||
        typeof source.groupId !== "string"
      )
        return false;
      if (
        !node.modifiers.every(
          (modifier) =>
            isObject(modifier) &&
            ((modifier.kind === "explode" &&
              hasOnlyKeys(modifier, ["kind"], ["face"]) &&
              (modifier.face === undefined || isObject(modifier.face))) ||
              (modifier.kind === "rerollOnce" &&
                hasOnlyKeys(modifier, ["kind", "face"]) &&
                isObject(modifier.face))),
        )
      )
        return false;
      if (node.reducer === undefined) return true;
      if (!isObject(node.reducer)) return false;
      if (node.reducer.kind === "countSymbol") {
        return hasOnlyKeys(node.reducer, ["kind", "symbol"]) && typeof node.reducer.symbol === "string";
      }
      return (
        hasOnlyKeys(node.reducer, ["kind", "amount"]) &&
        typeof node.reducer.kind === "string" &&
        ["keepHighest", "keepLowest", "countAtLeast", "countAtMost", "countEqual"].includes(
          node.reducer.kind,
        ) &&
        isObject(node.reducer.amount)
      );
    }
    default:
      return false;
  }
}

function hasOnlyKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  const keys = Object.keys(value);
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
