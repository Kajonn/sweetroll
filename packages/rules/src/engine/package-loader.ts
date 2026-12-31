import { decodeSystemPackage } from "../package/codec.ts";
import { decodeExtensionPackage } from "../package/extension.ts";
import type { ExtensionPackageV1, SystemPackageV1 } from "../package/schema/index.ts";
import { deepFreeze } from "./package-cache.ts";
import type { VersionId } from "./runtime.ts";

// The engine loads published packages through functions its caller supplies:
// the server reads PostgreSQL, tests use fixtures. Every loader returns a
// deep-frozen package that callers must not mutate; the fixture loaders freeze
// theirs too, so tests catch a mutation the same way production would.

/**
 * Whatever the caller needs to read consistently, such as an open database
 * transaction. The engine passes it through to the loader untouched.
 */
export type LoadContext = unknown;

export type PublishedPackageLoader = (
  versionId: VersionId,
  context?: LoadContext,
) => Promise<SystemPackageV1 | null>;

export type PublishedExtensionLoader = (
  versionId: VersionId,
  context?: LoadContext,
) => Promise<ExtensionPackageV1 | null>;

export class PublishedPackageCorruptError extends Error {
  readonly code = "published_package_corrupt";
  readonly versionId: VersionId;

  constructor(versionId: VersionId) {
    super(`Published package ${versionId} is corrupt.`);
    this.name = "PublishedPackageCorruptError";
    this.versionId = versionId;
  }
}

/** Decodes stored package JSON and checks it against the stored checksum. */
export function decodePublishedPackage(
  versionId: VersionId,
  packageJson: unknown,
  storedChecksum: string,
): SystemPackageV1 {
  const decoded = decodeSystemPackage(packageJson);
  if (!decoded.ok || decoded.value.integrity.checksum !== storedChecksum) {
    throw new PublishedPackageCorruptError(versionId);
  }
  return decoded.value;
}

/** Decodes stored extension JSON and checks its checksum and version. */
export function decodePublishedExtension(
  versionId: VersionId,
  packageJson: unknown,
  storedChecksum: string,
): ExtensionPackageV1 {
  const decoded = decodeExtensionPackage(packageJson);
  if (
    !decoded.ok ||
    decoded.value.integrity.checksum !== storedChecksum ||
    decoded.value.versionId !== versionId
  ) {
    throw new PublishedPackageCorruptError(versionId);
  }
  return decoded.value;
}

export function createFixturePublishedPackageLoader(
  packages: readonly SystemPackageV1[],
): PublishedPackageLoader {
  return async (versionId) => {
    const packageValue = packages.find((candidate) => candidate.versionId === versionId);
    if (packageValue === undefined) return null;
    return deepFreeze(decodePublishedPackage(versionId, packageValue, packageValue.integrity.checksum));
  };
}

export function createFixturePublishedExtensionLoader(
  packages: readonly ExtensionPackageV1[],
): PublishedExtensionLoader {
  return async (versionId) => {
    const found = packages.find((candidate) => candidate.versionId === versionId);
    if (found === undefined) return null;
    const decoded = decodeExtensionPackage(found);
    if (!decoded.ok) throw new PublishedPackageCorruptError(versionId);
    return deepFreeze(decoded.value);
  };
}
