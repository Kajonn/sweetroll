// Character resolution: the entry point the server and the web app use.
// The rules language and the package format have their own entry points,
// `@sweetroll/rules/language` and `@sweetroll/rules/package`.
export { createEffectivePackageLoader, throwUnexpectedLoadFailure } from "./engine/composition-loader.ts";
export type {
  CompositionLoadError,
  CompositionLoadResult,
  EffectivePackageLoader,
} from "./engine/composition-loader.ts";
export { createDeterministicRng } from "./engine/deterministic-rng.ts";
export type { ErrorReporter, FailureContext } from "./engine/errors.ts";
export { ignoreErrors } from "./engine/errors.ts";
export type { CachedPackage, PackageCacheLimits } from "./engine/package-cache.ts";
export { approximateBytes, deepFreeze, PackageCache, sharedPackageCache } from "./engine/package-cache.ts";
export type {
  LoadContext,
  PublishedExtensionLoader,
  PublishedPackageLoader,
} from "./engine/package-loader.ts";
export {
  createFixturePublishedExtensionLoader,
  createFixturePublishedPackageLoader,
  decodePublishedExtension,
  decodePublishedPackage,
  PublishedPackageCorruptError,
} from "./engine/package-loader.ts";
export * from "./engine/runtime.ts";
export { campaignRollRequirements, findProjectedAction, targetEntityIds } from "./engine/roll-context.ts";
export { unqualifiedId } from "./language/compose.ts";
export type { TemplateBaseChange, TemplateContent } from "./package/templates.ts";
export {
  applicableBase,
  checkTemplateBaseChange,
  copyTemplate,
  resolveTemplateBase,
  templateBases,
} from "./package/templates.ts";
