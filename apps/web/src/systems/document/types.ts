import type { SystemDocumentV1 } from "@sweetroll/rules/schema";

// The parts of a system's document, by the names that the builder uses.

export type SystemDocument = SystemDocumentV1;
export type Entity = SystemDocument["entities"][number];
export type Field = Entity["fields"][number];
export type FieldKind = Field["kind"];
export type FieldOf<Kind extends FieldKind> = Extract<Field, { kind: Kind }>;
export type Expression = SystemDocument["expressions"][number];
export type Context = Expression["context"];
export type ValueType = Expression["resultType"];
export type Action = SystemDocument["actions"][number];
export type ActionOf<Kind extends Action["kind"]> = Extract<Action, { kind: Kind }>;
export type Template = SystemDocument["templates"][number];
export type GrantedAction = Template["grantedActions"][number];
export type RollAction = ActionOf<"roll">;
export type GrantedRoll = Extract<GrantedAction, { kind: "roll" }>;
export type Slot = SystemDocument["slots"][number];
export type Sheet = SystemDocument["sheets"][number];
export type SheetSection = Sheet["sections"][number];
export type SheetElement = SheetSection["elements"][number];
export type Dataset = SystemDocument["referenceData"][number];
export type Validation = SystemDocument["validations"][number];
export type Die = NonNullable<SystemDocument["dice"]>[number];
export type Deck = NonNullable<SystemDocument["decks"]>[number];

/** What has attributes: a kind of character or an item. */
export type Owner = { readonly kind: "entity" | "template"; readonly id: string };
/** An action of the system, or of an item. */
export type ActionPlace = { readonly templateId?: string | undefined; readonly actionId: string };
