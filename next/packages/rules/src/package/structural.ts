import { sheetActionOwners, validationOwner } from "../language/owners.ts";
import { fieldWithDatasetOptions, validateDataset } from "./reference-data.ts";
import { validatePushPolicies } from "../language/push-policy.ts";
import { PACKAGE_LIMITS } from "./limits.ts";
import type { PackageDiagnostic } from "./diagnostics.ts";
import type { SystemDocumentV1, SystemPackageV1 } from "./schema/index.ts";
import { validateBudgets } from "./budgets.ts";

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
      // Design 6.4: a template resource may have a calculated maximum; extension templates may not.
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
          // Slot branch. Unknown element kinds are ignored; a slot element
          // must reference a defined slot.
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

  // A deck's cards are the records of one dataset (design 6.4).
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
