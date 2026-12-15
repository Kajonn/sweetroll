/** Public Systems capability for campaign derivation; mechanics remain package-owned. */
import type { SystemPackageV1, ObjectTemplateV1 } from "./schema/index.ts";
import { validDefaults, templateApplicable } from "../engine/effective-entry.ts";
export type { PublishedPackageLoader } from "../engine/package-loader.ts";
// Design 6.7: version changes that campaigns apply inside their own transaction.
export { checkTemplateBaseChange, checkVersionChange } from "../engine/version-change.ts";
export type {
  TemplateBaseChange,
  VersionChangeDirection,
  VersionChangeReport,
} from "../engine/version-change.ts";
export function resolveTemplateBase(
  pkg: SystemPackageV1,
  id: string,
  kind: string,
  defaults: Record<string, unknown>,
): ObjectTemplateV1 | undefined {
  const t = pkg.templates.find((t) => t.id === id && t.kind === kind);
  return t && validDefaults(t, defaults) && pkg.entities.some((e) => templateApplicable(pkg, e, t))
    ? t
    : undefined;
}
