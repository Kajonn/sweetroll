import { DefinitionIdSchema, ImageDescriptorSchema, ResourceValueV1Schema } from "@sweetroll/rules/schema";
import { type Static, type TLiteral, type TProperties, type TSchema, Type } from "@sinclair/typebox";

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

/** What a command on one revision of a record sends. */
export const revisionCommand = { expectedRevision: Revision, idempotencyKey: IdempotencyKey };

/** A place in a list whose order is not by ID alone. The server reads only the cursors it made. */
export const Cursor = Type.String({ minLength: 1, maxLength: 2048 });

export const Name = Type.String({ minLength: 1, maxLength: 120, pattern: "\\S" });

/** A value that formulas read. */
export const Scalar = Type.Union([Text, Type.Number(), Type.Boolean(), Type.Null()]);
/** A stored field value: a scalar, the chosen options, or a resource. */
export const FieldValue = Type.Union([Scalar, Type.Array(Text), ResourceValueV1Schema]);
export const FieldValues = Type.Record(DefinitionIdSchema, FieldValue, {
  maxProperties: 512,
  additionalProperties: false,
});

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;

export const imageUpload = {
  description: Type.String({ minLength: 1, maxLength: 500 }),
  contentType: ImageDescriptorSchema.properties.contentType,
  dataBase64: Type.String({ minLength: 1, maxLength: MAX_IMAGE_BASE64 }),
};
export const IMAGE_BODY_LIMIT = MAX_IMAGE_BASE64 + 16 * 1024;

/** The revision of an image slot: 0 until its first picture. */
export const ImageRevision = Type.Integer({ minimum: 0, maximum: 2_147_483_647 });
export const ImageState = object({ revision: ImageRevision, image: nullable(ImageDescriptorSchema) });
export type ImageState = Static<typeof ImageState>;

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
export type Diagnostic = Static<typeof Diagnostic>;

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
