import type { ExtensionDocumentV1 } from "@sweetroll/rules/schema";
import type { SystemDocument } from "./types.ts";

// An extension has items and their formulas. While it is edited it stands in a
// document of its system, so that everything that works on a system works on
// it: words for formulas, places on sheets, dice and tables.

/** An extension with the version of its system that it is made for. */
export type ExtensionDraft = ExtensionDocumentV1 & { readonly baseVersionId: string };

/** What belongs to the system has this before its ID, so that nothing of the extension has the same. */
const OF_SYSTEM = "system:";
const isOfSystem = ({ id }: { readonly id: string }) => id.startsWith(OF_SYSTEM);

/** A system to add to. Its formulas have IDs that no formula of an extension can have. */
export const baseOf = (system: SystemDocument): SystemDocument => ({
  ...(JSON.parse(JSON.stringify(system), (key, value) =>
    key === "expressionId" || key === "maxExpressionId" ? `${OF_SYSTEM}${value}` : value,
  ) as SystemDocument),
  expressions: system.expressions.map((one) => ({ ...one, id: `${OF_SYSTEM}${one.id}` })),
});

/** The system with the items of the extension in the place of its own. */
export const withBase = (
  base: SystemDocument,
  { metadata, expressions, templates }: ExtensionDraft,
): SystemDocument => ({ ...base, metadata: { ...base.metadata, ...metadata }, expressions, templates });

/** The extension again, from its system. */
export const withoutBase = (
  draft: ExtensionDraft,
  { metadata: { name, description, language }, expressions, templates }: SystemDocument,
): ExtensionDraft => ({ ...draft, metadata: { name, description, language }, expressions, templates });

/** The extension with the items of the system beside its own. */
export const withItemsOf = (document: SystemDocument, base: SystemDocument): SystemDocument => ({
  ...document,
  templates: [
    ...document.templates,
    ...base.templates.map((one) => ({ ...one, id: `${OF_SYSTEM}${one.id}` })),
  ],
  expressions: [...document.expressions, ...base.expressions],
});

/** Takes the items of the system away again. */
export const withoutItemsOf = (document: SystemDocument): SystemDocument => ({
  ...document,
  templates: document.templates.filter((one) => !isOfSystem(one)),
  expressions: document.expressions.filter((one) => !isOfSystem(one)),
});
