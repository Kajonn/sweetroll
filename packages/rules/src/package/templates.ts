import { materializeDefaults, templateApplicable, validDefaults } from "../engine/effective-entry.ts";
import type { DerivedBase, EntrySource } from "./schema/dynamic.ts";
import type { CharacterEntryV1, ObjectTemplateV1, SystemPackageV1, TemplateKind } from "./schema/index.ts";

// What a GM adds to a campaign: a template with text of its own, or one that
// takes its fields and actions from a template of the rules, its base.

export { checkTemplateBaseChange } from "../engine/version-change.ts";
export type { TemplateBaseChange } from "../engine/version-change.ts";

/** What a campaign's template holds. */
export type TemplateContent = {
  readonly name: string;
  readonly description?: string;
  readonly notes?: string;
  readonly defaultQuantity?: number;
  /** The template of the rules that it is made from, in the exact package. */
  readonly base?: DerivedBase;
  readonly defaultValues?: Record<string, unknown>;
};

/** A template of the rules that a campaign's template can be made from with these values. */
export function resolveTemplateBase(
  pkg: SystemPackageV1,
  id: string,
  kind: string,
  defaults: Record<string, unknown>,
): ObjectTemplateV1 | undefined {
  const template = pkg.templates.find((candidate) => candidate.id === id && candidate.kind === kind);
  return template &&
    validDefaults(template, defaults) &&
    pkg.entities.some((entity) => templateApplicable(pkg, entity, template))
    ? template
    : undefined;
}

/** The templates of the rules that a campaign's template can be made from. */
export const templateBases = (pkg: SystemPackageV1): ObjectTemplateV1[] =>
  pkg.templates.filter(({ id, kind }) => resolveTemplateBase(pkg, id, kind, {}) !== undefined);

/**
 * The base of a campaign's template for one kind of character: null when it
 * has none, undefined when this character cannot use it.
 */
export function applicableBase(
  pkg: SystemPackageV1,
  entityId: string,
  { base, defaultValues = {} }: TemplateContent,
  slotId?: string,
): ObjectTemplateV1 | null | undefined {
  if (base === undefined) return null;
  const entity = pkg.entities.find((candidate) => candidate.id === entityId);
  const template = pkg.templates.find((candidate) => candidate.id === base.templateId);
  return entity !== undefined &&
    template !== undefined &&
    base.versionId === pkg.versionId &&
    base.packageChecksum === pkg.integrity.checksum &&
    validDefaults(template, defaultValues) &&
    templateApplicable(pkg, entity, template, slotId)
    ? template
    : undefined;
}

/**
 * The copy of a campaign's template that goes on a sheet. It keeps what it
 * was made from, so a later change of the template does not reach it.
 * Undefined when this character cannot use its base in this slot.
 */
export function copyTemplate(
  pkg: SystemPackageV1,
  entityId: string,
  template: { readonly kind: TemplateKind; readonly content: TemplateContent; readonly source: EntrySource },
  place: { readonly entryId: string; readonly slotId: string },
): CharacterEntryV1 | undefined {
  const { kind, content, source } = template;
  const base = applicableBase(pkg, entityId, content, place.slotId);
  if (base === undefined) return undefined;
  const text = { name: content.name, description: content.description ?? "", notes: content.notes ?? "" };
  const amount = kind === "item" ? { quantity: content.defaultQuantity ?? 1 } : {};
  const snapshot = { kind, values: text, ...amount };
  const entry = { ...place, templateId: null, source, ...amount };
  if (base === null || content.base === undefined) return { ...entry, values: text, snapshot };
  const values = materializeDefaults(base, content.defaultValues);
  return {
    ...entry,
    values,
    snapshot: { ...snapshot, base: { ...content.base }, defaultValues: structuredClone(values) },
  };
}
