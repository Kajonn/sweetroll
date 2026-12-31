import type { TSchema } from "@sinclair/typebox";
import { Ajv, type ValidateFunction } from "ajv";
import type { FormatsPlugin } from "ajv-formats";
import * as formats from "ajv-formats";
import type { FastifySchemaCompiler } from "fastify";

// Request bodies are validated exactly as sent: no type coercion and no
// defaults filled in, and schemas reject unknown properties. Query strings
// and path parameters arrive as text, so they are coerced to their types.

// ajv-formats is CommonJS: the plugin is its `module.exports`, which Node
// exposes as the namespace's `default`.
const addFormats = (formats as unknown as { default: FormatsPlugin }).default;

function compiler(options: { coerceTypes: false | "array"; useDefaults: boolean }): Ajv {
  const ajv = new Ajv({ ...options, removeAdditional: false, allErrors: false, strict: true });
  addFormats(ajv, ["uuid", "date-time", "uri"]);
  return ajv;
}

const exact = compiler({ coerceTypes: false, useDefaults: false });
const coercing = compiler({ coerceTypes: "array", useDefaults: true });

export const validatorCompiler: FastifySchemaCompiler<object> = ({ schema, httpPart }) =>
  (httpPart === "body" ? exact : coercing).compile(schema);

/** Says what in an answer does not match its schema, or `undefined`. Compiles on first use. */
export function responseChecker(schema: TSchema): (value: unknown) => string | undefined {
  let validate: ValidateFunction | undefined;
  return (value) => {
    validate ??= exact.compile(schema);
    return validate(value) ? undefined : exact.errorsText(validate.errors);
  };
}
