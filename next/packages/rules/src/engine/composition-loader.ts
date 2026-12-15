import { ignoreErrors, type ErrorReporter } from "./errors.ts";

import type { ExtensionPackageV1, SystemPackageV1 } from "../package/schema/index.ts";
import { composeRules, effectivePackage, type ExtensionRef } from "../language/compose.ts";
import { approximateBytes, deepFreeze, sharedPackageCache, type PackageCache } from "./package-cache.ts";
import {
  PublishedPackageCorruptError,
  type LoadContext,
  type PublishedExtensionLoader,
  type PublishedPackageLoader,
} from "./package-loader.ts";

// System extensions, stage E3 (design 6.8). Loads a base system version plus
// the extension versions a character or campaign is built on and returns the
// effective package the runtime evaluates (see `effectivePackage`).
//
// Every call loads the base and each extension through the package loaders,
// so existence, ownership and corruption are checked the same way each time;
// with the PostgreSQL loaders those loads are in-process cache hits after the
// first one (package-cache.ts). The composed result is cached in the same
// LRU, keyed by the checksums of its verified components. That key is
// content-addressed and only reachable after the components were loaded, so
// a composition computed inside a transaction exposes nothing on its own.

export type CompositionLoadError =
  | { code: "not_found"; message: string }
  | { code: "invalid_package"; message: string; versionId?: string }
  | {
      code: "internal";
      message: string;
      /** The unexpected exception behind the failure, for callers that report it with their request context. */
      cause?: unknown;
    };

export type CompositionLoadResult =
  | { ok: true; value: SystemPackageV1 }
  | { ok: false; error: CompositionLoadError };

export type EffectivePackageLoader = (
  versionId: string,
  extensions: readonly ExtensionRef[] | undefined,
  context?: LoadContext,
) => Promise<CompositionLoadResult>;

export function createEffectivePackageLoader(input: {
  loadPackage: PublishedPackageLoader;
  loadExtensionPackage?: PublishedExtensionLoader;
  /** Defaults to the process-wide package cache. */
  cache?: PackageCache;
  /** Design 11.4: unexpected load failures are reported before they become `internal`. */
  reportError?: ErrorReporter;
}): EffectivePackageLoader {
  const cache = input.cache ?? sharedPackageCache;
  const reportError = input.reportError ?? ignoreErrors;
  return async (versionId, extensions, context) => {
    try {
      const base = await input.loadPackage(versionId, context);
      if (base === null)
        return { ok: false, error: { code: "not_found", message: "Published version not found." } };
      if (base.versionId !== versionId) {
        return {
          ok: false,
          error: { code: "invalid_package", message: "Published package version differs from the request." },
        };
      }
      if (extensions === undefined || extensions.length === 0) return { ok: true, value: base };
      if (input.loadExtensionPackage === undefined) {
        return { ok: false, error: { code: "internal", message: "Extension packages cannot be loaded." } };
      }

      const loaded: ExtensionPackageV1[] = [];
      for (const ref of extensions) {
        const extension = await input.loadExtensionPackage(ref.versionId, context);
        if (extension === null)
          return { ok: false, error: { code: "not_found", message: "Extension version not found." } };
        if (extension.extensionId !== ref.extensionId) {
          return {
            ok: false,
            error: {
              code: "invalid_package",
              message: "Extension version belongs to another extension.",
              versionId: ref.versionId,
            },
          };
        }
        loaded.push(extension);
      }
      const key = compositionKey(base, loaded);
      const cached = cache.get(key);
      if (cached?.kind === "composition") return { ok: true, value: cached.value };

      const composed = composeRules(base, loaded);
      if (!composed.ok) {
        return {
          ok: false,
          error: {
            code: "invalid_package",
            message: composed.diagnostics[0]?.message ?? "The extensions do not fit this system version.",
          },
        };
      }
      const effective = deepFreeze(effectivePackage(composed.value));
      // Charged for its components too: it keeps them alive after eviction.
      const bytes = loaded.reduce(
        (sum, extension) => sum + approximateBytes(extension),
        approximateBytes(base),
      );
      cache.set(key, { kind: "composition", value: effective }, bytes);
      return { ok: true, value: effective };
    } catch (error) {
      if (error instanceof PublishedPackageCorruptError) {
        return {
          ok: false,
          error: {
            code: "invalid_package",
            message: "Published package is corrupt.",
            versionId: error.versionId,
          },
        };
      }
      reportError(error, { operation: "runtime.loadPackage" });
      return { ok: false, error: { code: "internal", message: "Package loading failed.", cause: error } };
    }
  };
}

/**
 * For callers inside their own module error handling (design 11.4): rethrows
 * the exception behind an unexpected `internal` load failure, so the caller
 * reports it with its request ID and maps it like any other unexpected
 * failure instead of treating it as a missing or unfit composition. Every
 * other result is returned unchanged.
 */
export function throwUnexpectedLoadFailure(result: CompositionLoadResult): CompositionLoadResult {
  if (!result.ok && result.error.code === "internal" && result.error.cause !== undefined)
    throw result.error.cause;
  return result;
}

function compositionKey(base: SystemPackageV1, extensions: readonly ExtensionPackageV1[]): string {
  const parts = extensions.map((extension) => extension.integrity.checksum).sort();
  return ["composition", base.integrity.checksum, ...parts].join("|");
}
