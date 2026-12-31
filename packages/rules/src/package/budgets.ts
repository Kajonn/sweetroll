import { Buffer } from "node:buffer";
import { namedGroups, validateDiceGroups } from "../language/groups.ts";
import { measureAst } from "./ast-limits.ts";
import { PACKAGE_LIMITS } from "./limits.ts";
import type { PackageDiagnostic } from "./diagnostics.ts";
import type { SystemDocumentV1, SystemPackageV1 } from "./schema/index.ts";

// Size budgets of a system document or package: item counts, expression
// sizes and the effective limits a package declares.

export function validateBudgets(
  value: SystemDocumentV1 | SystemPackageV1,
  prefix: string,
  extension: boolean,
): PackageDiagnostic[] {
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
