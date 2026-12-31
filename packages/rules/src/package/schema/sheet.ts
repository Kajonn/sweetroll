import { type Static, Type } from "@sinclair/typebox";

import { PACKAGE_LIMITS } from "../limits.ts";
import { DefinitionIdSchema } from "./common.ts";
import { LabelSchema, TextSchema } from "./text.ts";

// Sheet layout: sections of headings, fields, resources, actions and slots.

export const HeadingSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("heading"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    text: TextSchema,
    level: Type.Union([Type.Literal(2), Type.Literal(3)]),
  },
  { additionalProperties: false },
);
export type HeadingSheetElementV1 = Static<typeof HeadingSheetElementV1Schema>;

export const FieldSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("field"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    fieldId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type FieldSheetElementV1 = Static<typeof FieldSheetElementV1Schema>;

export const ResourceSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("resource"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    resourceId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ResourceSheetElementV1 = Static<typeof ResourceSheetElementV1Schema>;

export const ActionSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("action"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    actionId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ActionSheetElementV1 = Static<typeof ActionSheetElementV1Schema>;

// Slot placement element.
// Binds a sheet position to a slot definition from `slots`; the runtime
// projects the slot's entries (and their granted actions) at this position.
// Additive union member: sheets without slot elements validate exactly as
// before, and documents/packages carrying them now survive strict decode.
export const SlotSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("slot"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    slotId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type SlotSheetElementV1 = Static<typeof SlotSheetElementV1Schema>;

export const SheetElementV1Schema = Type.Union([
  HeadingSheetElementV1Schema,
  FieldSheetElementV1Schema,
  ResourceSheetElementV1Schema,
  ActionSheetElementV1Schema,
  SlotSheetElementV1Schema,
]);
export type SheetElementV1 = Static<typeof SheetElementV1Schema>;

export const SheetSectionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    // Design 6.3: shown only while this boolean field of the sheet's entity is true.
    visibleWhen: Type.Optional(DefinitionIdSchema),
    elements: Type.Array(SheetElementV1Schema, { maxItems: PACKAGE_LIMITS.sheetElements }),
  },
  { additionalProperties: false },
);
export type SheetSectionV1 = Static<typeof SheetSectionV1Schema>;

export const SheetV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    targetEntityId: DefinitionIdSchema,
    sections: Type.Array(SheetSectionV1Schema, {
      maxItems: PACKAGE_LIMITS.sectionsPerSheet,
    }),
  },
  { additionalProperties: false },
);
export type SheetV1 = Static<typeof SheetV1Schema>;
