import { type Static, Type } from "@sinclair/typebox";
import { ResourceValueV1Schema } from "../fields/resource.ts";
import { ActionInputV1Schema, ActionV1Schema, RollActionV1Schema } from "../package/schema/actions.ts";
import { ScalarValueSchema } from "../package/schema/common.ts";
import { SystemPresentationSchema, TemplateKindSchema } from "../package/schema/document.ts";
import { EntrySourceSchema, GrantedActionV1Schema } from "../package/schema/dynamic.ts";
import { FieldV1Schema } from "../package/schema/fields.ts";

// Design 6.3: what a sheet shows for one observed character. The view is
// derived on every read and never stored; clients render it as given.

const Id = Type.String({ minLength: 1 });
const closed = { additionalProperties: false } as const;

export const ViewValidationV1Schema = Type.Object(
  {
    validationId: Id,
    severity: Type.Union([Type.Literal("error"), Type.Literal("warning")]),
    message: Type.String(),
    targetDefinitionId: Id,
  },
  closed,
);
export type ViewValidationV1 = Static<typeof ViewValidationV1Schema>;

export const ViewChoiceV1Schema = Type.Object({ id: Id, label: Type.String() }, closed);
export type ViewChoiceV1 = Static<typeof ViewChoiceV1Schema>;

/** The limits an editor enforces for a field; each field kind gives the ones it has. */
export const ViewFieldConstraintsV1Schema = Type.Object(
  {
    required: Type.Optional(Type.Boolean()),
    min: Type.Optional(Type.Number()),
    max: Type.Optional(Type.Number()),
    step: Type.Optional(Type.Number()),
    minLength: Type.Optional(Type.Integer({ minimum: 0 })),
    maxLength: Type.Optional(Type.Integer({ minimum: 0 })),
    options: Type.Optional(Type.Array(ViewChoiceV1Schema)),
  },
  closed,
);
export type ViewFieldConstraintsV1 = Static<typeof ViewFieldConstraintsV1Schema>;

export type ViewActionInputV1 = Static<typeof ActionInputV1Schema>;

const viewValidations = Type.Array(ViewValidationV1Schema);
const campaignRoll = {
  target: RollActionV1Schema.properties.target,
  respondsTo: Type.Optional(Type.Literal(true)),
};

export const ViewFieldElementV1Schema = Type.Object(
  {
    kind: Type.Literal("field"),
    id: Id,
    fieldId: Id,
    label: Type.String(),
    /** Resources have their own element kind. */
    fieldKind: Type.Exclude(Type.Index(FieldV1Schema, ["kind"]), Type.Literal("resource")),
    value: Type.Union([ScalarValueSchema, Type.Array(Id)]),
    editable: Type.Boolean(),
    constraints: ViewFieldConstraintsV1Schema,
    validations: viewValidations,
  },
  closed,
);

export const ViewElementV1Schema = Type.Union([
  Type.Object(
    {
      kind: Type.Literal("heading"),
      id: Id,
      text: Type.String(),
      level: Type.Union([Type.Literal(2), Type.Literal(3)]),
    },
    closed,
  ),
  ViewFieldElementV1Schema,
  Type.Object(
    {
      kind: Type.Literal("resource"),
      id: Id,
      resourceId: Id,
      label: Type.String(),
      value: ResourceValueV1Schema,
      min: Type.Number(),
      max: Type.Number(),
      step: Type.Number(),
      resetTo: Type.Union([Type.Literal("min"), Type.Literal("max")]),
      computedMaximum: Type.Optional(Type.Boolean()),
      validations: viewValidations,
    },
    closed,
  ),
  Type.Object(
    {
      kind: Type.Literal("action"),
      id: Id,
      actionId: Id,
      label: Type.String(),
      actionKind: Type.Index(ActionV1Schema, ["kind"]),
      /** Design 6.4: the deck a draw or shuffle uses, and how many cards a draw takes. */
      deck: Type.Optional(
        Type.Object({ deckId: Id, label: Type.String(), count: Type.Optional(Type.Integer()) }, closed),
      ),
      ...campaignRoll,
      inputs: Type.Array(ActionInputV1Schema),
      validations: viewValidations,
      /** Set on an action a slot entry grants, shown after that entry; absent for sheet actions. */
      entryId: Type.Optional(Id),
    },
    closed,
  ),
  Type.Object(
    {
      kind: Type.Literal("slot"),
      id: Id,
      slotId: Id,
      label: Type.String(),
      accepts: Type.Array(TemplateKindSchema),
      entries: Type.Array(
        Type.Object(
          {
            source: Type.Optional(EntrySourceSchema),
            definition: Type.Optional(
              Type.Object(
                {
                  id: Id,
                  label: Type.String(),
                  kind: TemplateKindSchema,
                  fields: Type.Array(
                    Type.Object(
                      {
                        ...ViewFieldConstraintsV1Schema.properties,
                        id: Id,
                        label: Type.String(),
                        kind: Type.Exclude(
                          Type.Index(FieldV1Schema, ["kind"]),
                          Type.Union([Type.Literal("computed"), Type.Literal("image")]),
                        ),
                        default: Type.Unknown(),
                      },
                      closed,
                    ),
                  ),
                  grantedActions: Type.Array(
                    Type.Object(
                      {
                        id: Id,
                        label: Type.String(),
                        kind: Type.Index(GrantedActionV1Schema, ["kind"]),
                        inputs: Type.Array(ActionInputV1Schema),
                        ...campaignRoll,
                      },
                      closed,
                    ),
                  ),
                },
                closed,
              ),
            ),
            metadata: Type.Optional(
              Type.Object(
                {
                  name: Type.String(),
                  description: Type.Optional(Type.String()),
                  notes: Type.Optional(Type.String()),
                },
                closed,
              ),
            ),
            entryId: Id,
            templateId: Type.Union([Id, Type.Null()]),
            /** Design 6.8: the extension of the entry's template; absent for base templates. */
            extensionId: Type.Optional(Id),
            label: Type.String(),
            values: Type.Record(Type.String(), Type.Unknown()),
            /** Computed template fields of the entry, in template order; absent when there are none. */
            derived: Type.Optional(
              Type.Array(Type.Object({ id: Id, label: Type.String(), value: ScalarValueSchema }, closed)),
            ),
            quantity: Type.Optional(Type.Integer({ minimum: 1 })),
          },
          closed,
        ),
      ),
    },
    closed,
  ),
]);
export type ViewElementV1 = Static<typeof ViewElementV1Schema>;
export type ViewSlotEntryV1 = Extract<ViewElementV1, { kind: "slot" }>["entries"][number];

export const ViewSectionV1Schema = Type.Object(
  { id: Id, label: Type.String(), elements: Type.Array(ViewElementV1Schema) },
  closed,
);
export type ViewSectionV1 = Static<typeof ViewSectionV1Schema>;

export const ViewSheetV1Schema = Type.Object(
  { id: Id, label: Type.String(), sections: Type.Array(ViewSectionV1Schema) },
  closed,
);
export type ViewSheetV1 = Static<typeof ViewSheetV1Schema>;

export const CharacterViewV1Schema = Type.Object(
  {
    presentation: Type.Optional(SystemPresentationSchema),
    projectionVersion: Type.Literal("1.0"),
    systemId: Id,
    versionId: Id,
    packageChecksum: Id,
    entityId: Id,
    entityLabel: Type.String(),
    sheets: Type.Array(ViewSheetV1Schema),
    /** Required fields still empty, shown when a character is created. */
    completionFields: Type.Optional(Type.Array(ViewFieldElementV1Schema)),
    derivedValues: Type.Record(Type.String(), ScalarValueSchema),
    validations: viewValidations,
  },
  closed,
);
export type CharacterViewV1 = Static<typeof CharacterViewV1Schema>;
