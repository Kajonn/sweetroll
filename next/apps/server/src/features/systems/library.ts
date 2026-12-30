import { documentFromPackage } from "@sweetroll/rules/authoring";
import type { SystemDocumentV1, SystemPackageV1 } from "@sweetroll/rules/package";
import type { Principal } from "../../kernel/principal.ts";
import { mayUseVersion, systemRights } from "../../policy/systems.ts";
import { findSystem, findVersion, listVersions, type VersionRecord } from "./records.ts";
import type { SystemServices } from "./services.ts";

// Reads of published versions.

/** The versions of one of the person's own systems, newest first. */
export async function readVersions(
  services: SystemServices,
  principal: Principal,
  systemId: string,
): Promise<VersionRecord[] | undefined> {
  const system = await findSystem(services.pool, systemId);
  if (system?.kind !== "system" || !systemRights(principal, system).read) return undefined;
  return listVersions(services.pool, systemId);
}

/** A version of one of the person's own systems, also one that takes no new use, and what it was made from. */
export async function readVersion(
  services: SystemServices,
  principal: Principal,
  versionId: string,
): Promise<{ version: VersionRecord; document: SystemDocumentV1 } | undefined> {
  const found = await findVersion(services.pool, versionId);
  if (found?.system.kind !== "system" || !systemRights(principal, found.system).read) return undefined;
  const pkg = await services.packages.loadSystem(versionId);
  return pkg === null ? undefined : { version: found.version, document: documentFromPackage(pkg) };
}

type Dataset = SystemPackageV1["referenceData"][number];

/** The reference tables of a version that the person may use. */
export async function readReferenceData(
  services: SystemServices,
  principal: Principal,
  versionId: string,
): Promise<readonly Dataset[] | undefined> {
  const found = await findVersion(services.pool, versionId);
  if (found === undefined || !mayUseVersion(principal, found.system, found.version)) return undefined;
  return (await services.packages.loadSystem(versionId))?.referenceData;
}

export const datasetSummary = ({ id, label, records }: Dataset) => ({
  datasetId: id,
  label,
  records: records.length,
});

export const datasetJson = ({ id, label, records }: Dataset) => ({
  datasetId: id,
  label,
  records: records.map((record) => ({ id: record.id, label: record.label, values: record.values })),
});
