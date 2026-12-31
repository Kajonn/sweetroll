import type { CharacterEntryV1, ObjectTemplateV1, SystemPackageV1 } from "../package/schema/index.ts";
import { evaluate, type BindingValue, type EvaluationBindings } from "../language/evaluate.ts";
import { fieldType } from "../fields/registry.ts";

type ItemBindings = EvaluationBindings["fields"];

/**
 * The `item.` scope of one entry: its stored values (template defaults where
 * unset) and a `derive` function that evaluates a computed template field on
 * demand. Computed fields read only the entry and reference data, so the
 * result depends on nothing but the entry and the pinned package.
 */
export function entryItemScope(
  pkg: SystemPackageV1,
  template: ObjectTemplateV1,
  entry: CharacterEntryV1,
  /** The character's stored fields; template formulas may read them through `fields.` (design 6.4). */
  fields: Readonly<Record<string, BindingValue>> = {},
): {
  item: ItemBindings;
  derive: (fieldId: string) => boolean;
  computedIds: string[];
  /** Value of a template expression against this entry, such as a resource's calculated maximum. */
  evaluateExpression: (expressionId: string) => BindingValue | undefined;
} {
  const item: ItemBindings = {};
  const computed = new Map(
    template.fields.flatMap((field) =>
      field.kind === "computed" ? [[field.id, field.expressionId] as const] : [],
    ),
  );
  for (const field of template.fields) {
    if (!fieldType(field).entryValue) continue;
    const value = Object.hasOwn(entry.values, field.id)
      ? entry.values[field.id]
      : "default" in field
        ? field.default
        : undefined;
    Object.assign(item, fieldType(field).bind(field, value));
  }
  const visiting = new Set<string>();
  const derive = (id: string): boolean => {
    const expressionId = computed.get(id);
    if (expressionId === undefined || Object.hasOwn(item, id)) return true;
    if (visiting.has(id)) return false;
    visiting.add(id);
    const expression = pkg.expressions.find((candidate) => candidate.id === expressionId);
    if (!expression || !expression.dependencies.every(derive)) return false;
    const result = evaluate(expression, {
      fields: { ...fields },
      inputs: {},
      item,
      datasets: pkg.referenceData,
    });
    if (!result.ok) return false;
    item[id] = result.result;
    visiting.delete(id);
    return true;
  };
  const evaluateExpression = (expressionId: string): BindingValue | undefined => {
    const expression = pkg.expressions.find((candidate) => candidate.id === expressionId);
    if (!expression || !expression.dependencies.every(derive)) return undefined;
    const result = evaluate(expression, {
      fields: { ...fields },
      inputs: {},
      item,
      datasets: pkg.referenceData,
    });
    return result.ok ? result.result : undefined;
  };
  return { item, derive, computedIds: [...computed.keys()], evaluateExpression };
}
