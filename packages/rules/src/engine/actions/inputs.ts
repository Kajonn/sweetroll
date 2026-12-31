import type { ActionInputV1 } from "../../package/schema/index.ts";
import { badRequest } from "../runtime-errors.ts";
import type { RuntimeResult, RuntimeScalar } from "../runtime-types.ts";

/**
 * Decodes the inputs a player supplies to a roll action. Entity roll actions
 * and granted roll actions take inputs the same way.
 */
export function decodeActionInputs(
  definitions: ActionInputV1[],
  supplied: Record<string, unknown>,
): RuntimeResult<Record<string, RuntimeScalar>> {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]));
  for (const id of Object.keys(supplied)) {
    if (!byId.has(id)) return badRequest("Action input is unknown.", id);
  }
  const values: Record<string, RuntimeScalar> = {};
  for (const definition of definitions) {
    if (definition.required && !Object.hasOwn(supplied, definition.id)) {
      return badRequest("Required action input is missing.", definition.id);
    }
    const value = Object.hasOwn(supplied, definition.id) ? supplied[definition.id] : definition.default;
    if (!validActionInput(definition, value))
      return badRequest("Action input value is invalid.", definition.id);
    values[definition.id] = value as RuntimeScalar;
  }
  return { ok: true, value: values };
}

function validActionInput(definition: ActionInputV1, value: unknown): boolean {
  switch (definition.valueType) {
    case "integer":
      return Number.isInteger(value);
    case "decimal":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "text":
      return typeof value === "string";
  }
}
