import { describe, expect, it } from "vitest";
import { FieldV1Schema, type FieldV1 } from "../package/schema/fields.ts";
import { validDocument } from "../package/schema/test-values.ts";
import { FIELD_TYPES, fieldType } from "./registry.ts";

const fields: FieldV1[] = validDocument().entities.flatMap((entity) => entity.fields);

describe("field-type registry", () => {
  it("lists each kind once and builds the field schema from the listed schemas, in order", () => {
    const kinds = FIELD_TYPES.map((type) => type.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(FieldV1Schema.anyOf).toEqual(FIELD_TYPES.map((type) => type.schema));
  });

  it("finds the listed type for a field of each kind", () => {
    for (const type of FIELD_TYPES) {
      expect(fieldType({ kind: type.kind } as FieldV1)).toBe(type);
    }
  });

  it("covers every kind in the reference document", () => {
    expect(new Set(fields.map((field) => field.kind))).toEqual(new Set(FIELD_TYPES.map((type) => type.kind)));
  });

  it.each(fields.map((field) => [field.kind, field] as const))(
    "accepts the starting value of a stored %s field",
    (_kind, field) => {
      const type = fieldType(field);
      if (!type.stored) return;
      expect(type.decode(field, structuredClone(type.initialValue(field)))).toMatchObject({ ok: true });
    },
  );

  it.each(fields.map((field) => [field.kind, field] as const))(
    "binds a stored %s value under the keys its binding types name",
    (_kind, field) => {
      const type = fieldType(field);
      if (!type.stored) return;
      const decoded = type.decode(field, structuredClone(type.initialValue(field)));
      if (!decoded.ok) throw new Error("starting value did not decode");
      expect(Object.keys(type.bind(field, decoded.value)).sort()).toEqual(
        Object.keys(type.bindingTypes(field)).sort(),
      );
    },
  );

  it("rejects a value of the wrong shape for every stored kind", () => {
    for (const field of fields) {
      const type = fieldType(field);
      if (!type.stored) continue;
      expect(type.decode(field, { unexpected: true })).toMatchObject({ ok: false });
    }
  });

  it("reports image values as unsupported rather than invalid", () => {
    const image = fields.find((field) => field.kind === "image");
    if (image === undefined) throw new Error("reference document has no image field");
    expect(fieldType(image).decode(image, "portrait.png")).toEqual({ ok: false, unsupported: true });
  });
});
