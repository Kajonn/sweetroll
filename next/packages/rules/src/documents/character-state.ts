import { type Static, Type } from "@sinclair/typebox";
import { ResourceValueV1Schema } from "../fields/resource.ts";
import { DefinitionIdSchema, ScalarValueSchema } from "../package/schema/common.ts";
import { CharacterEntryV1Schema } from "../package/schema/dynamic.ts";

/** One stored field value: a scalar, the chosen options of a multiple choice, or a resource. */
export const StoredValueV1Schema = Type.Union([
  ScalarValueSchema,
  Type.Array(DefinitionIdSchema),
  ResourceValueV1Schema,
]);
export type StoredValueV1 = Static<typeof StoredValueV1Schema>;

/**
 * Design 6.1: what is stored for a character. Derived fields are not stored;
 * observing the character derives them. Values are keyed by field ID and
 * entries by entry ID.
 */
export const CharacterStateV1Schema = Type.Object(
  {
    schemaVersion: Type.Literal("1.0"),
    values: Type.Record(DefinitionIdSchema, StoredValueV1Schema, { additionalProperties: false }),
    entries: Type.Record(Type.String(), CharacterEntryV1Schema),
  },
  { additionalProperties: false },
);
export type CharacterStateV1 = Static<typeof CharacterStateV1Schema>;
