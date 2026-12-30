import { type TLiteral, type TProperties, type TSchema, Type } from "@sinclair/typebox";

// The parts that several resources share.

/** An object that refuses properties it does not name. */
export const object = <Properties extends TProperties>(properties: Properties, description?: string) =>
  Type.Object(properties, {
    additionalProperties: false,
    ...(description === undefined ? {} : { description }),
  });

export const nullable = <Schema extends TSchema>(schema: Schema) => Type.Union([schema, Type.Null()]);

type LiteralSchemas<Values extends readonly string[]> = [
  ...{ -readonly [K in keyof Values]: TLiteral<Values[K]> },
];

/** One of a few fixed words. */
export const literals = <const Values extends readonly string[]>(...values: Values) =>
  Type.Union(values.map((value) => Type.Literal(value)) as unknown as LiteralSchemas<Values>);

export const Uuid = Type.String({ format: "uuid" });
export const DateTime = Type.String({ format: "date-time" });
export const Text = Type.String();
export const Revision = Type.Integer({ minimum: 1, maximum: 2_147_483_647 });
export const IdempotencyKey = Type.String({ minLength: 1, maxLength: 128, pattern: "\\S" });

export const pageQuery = <Cursor extends TSchema>(cursor: Cursor) =>
  object({
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
    cursor: Type.Optional(cursor),
  });

/** One finding about a system or extension document. */
export const Diagnostic = object({
  code: Text,
  message: Text,
  path: Type.String({ description: "JSON Pointer into the submitted document or command body." }),
  severity: literals("error", "warning"),
});

export const ErrorResponse = object({
  error: object({
    code: Text,
    message: Text,
    details: Type.Optional(
      Type.Object(
        {
          latestRevision: Type.Optional(nullable(Revision)),
          diagnostics: Type.Optional(Type.Array(Diagnostic)),
        },
        { additionalProperties: true },
      ),
    ),
  }),
  requestId: Text,
});
