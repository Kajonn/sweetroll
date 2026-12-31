import { randomUUID } from "node:crypto";
import type { Assessment, Publication, System, Workspace } from "@sweetroll/contracts";
import { compileDocument } from "@sweetroll/rules/authoring";
import type { SystemDocumentV1, SystemPackageV1 } from "@sweetroll/rules/package";
import {
  type CommandFailure,
  type CommandMeta,
  type CommandResult,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { systemRights } from "../../policy/systems.ts";
import { assessSystem, invalidPackage, toFinding } from "./assess.ts";
import { type OpenDraft, saveDraft, sourceChecksum } from "./drafts.ts";
import {
  type DraftRecord,
  findDraft,
  findSystem,
  listVersions,
  type SystemKind,
  type SystemRecord,
  type VersionRecord,
} from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";

// What a creator works on: a system with its draft, its versions and the
// draft's assessment, which every read and save makes anew.

export const systemJson = (system: SystemRecord): System => ({
  systemId: system.systemId,
  name: system.name,
  access: system.access,
  lifecycle: system.lifecycle,
  createdAt: system.createdAt,
  updatedAt: system.updatedAt,
});

export const publicationJson = ({ baseVersionId: _base, ...version }: VersionRecord): Publication => version;

export const workspaceJson = (
  system: SystemRecord,
  draft: Pick<DraftRecord, "revision" | "document" | "updatedAt">,
  versions: readonly VersionRecord[],
  assessment: Assessment,
): Workspace => ({
  system: systemJson(system),
  draft: {
    revision: draft.revision,
    document: draft.document as SystemDocumentV1,
    updatedAt: draft.updatedAt,
  },
  versions: versions.map(publicationJson),
  assessment,
});

/** Opens a draft that the person owns; `right` is what they want to do with it. */
export async function openDraft(
  services: SystemServices,
  principal: Principal,
  systemId: string,
  options: { kind?: SystemKind; right: "read" | "author" },
): Promise<OpenDraft | undefined> {
  const system = await findSystem(services.pool, systemId);
  if (system === undefined || !systemRights(principal, system)[options.right]) return undefined;
  if (options.kind !== undefined && system.kind !== options.kind) return undefined;
  const draft = await findDraft(services.pool, systemId);
  return draft && { system, draft };
}

export async function readWorkspace(
  services: SystemServices,
  principal: Principal,
  systemId: string,
): Promise<Workspace | undefined> {
  const open = await openDraft(services, principal, systemId, { kind: "system", right: "read" });
  if (open === undefined) return undefined;
  const versions = await listVersions(services.pool, systemId);
  return workspaceJson(open.system, open.draft, versions, assessSystem(open.draft.document).assessment);
}

/**
 * Refuses a save of a draft that has moved on, before any costly work. A save
 * with a key may be a retry of one that succeeded, so the command decides.
 */
export const checkSaveRevision = (draft: DraftRecord, meta: CommandMeta): CommandFailure | undefined => {
  const mayBeRetry = meta.idempotencyKey !== undefined && meta.expectedRevision !== undefined;
  return mayBeRetry || draft.revision === meta.expectedRevision ? undefined : staleRevision(draft.revision);
};

export async function saveSystemDraft(
  services: SystemServices,
  principal: Principal,
  systemId: string,
  input: unknown,
  meta: CommandMeta,
): Promise<CommandResult<Workspace>> {
  const open = await openDraft(services, principal, systemId, { kind: "system", right: "author" });
  if (open === undefined) return notFound;
  const stale = checkSaveRevision(open.draft, meta);
  if (stale !== undefined) return stale;
  const { document, assessment } = assessSystem(input);
  if (document === null) return invalidPackage(assessment.diagnostics, "This is not a system document.");

  const dropped: string[] = [];
  const outcome = await runCommand(
    services.kernel,
    saveDraft(dropped),
    principal,
    { systemId, kind: "system", document, sourceChecksum: sourceChecksum(document) },
    meta,
  );
  if (!outcome.ok) return outcome;
  await services.assets.release(dropped);
  const { system, draft } = outcome.result;
  const versions = await listVersions(services.pool, systemId);
  return { ...outcome, result: workspaceJson(system, { ...draft, document }, versions, assessment) };
}

export async function previewSystem(
  services: SystemServices,
  principal: Principal,
  systemId: string,
): Promise<CommandResult<{ systemId: string; sourceRevision: number; package: SystemPackageV1 }>> {
  const open = await openDraft(services, principal, systemId, { kind: "system", right: "author" });
  if (open === undefined) return notFound;
  const compiled = compileSystem(open, randomUUID(), "0.0.0");
  if (!compiled.ok) return compiled;
  const result = { systemId, sourceRevision: open.draft.revision, package: compiled.package };
  return { ok: true, result, replayed: false };
}

/** Assesses the exact draft and compiles it; an earlier assessment proves nothing. */
export function compileSystem(
  { system, draft }: OpenDraft,
  versionId: string,
  semanticVersion: string,
): { ok: true; package: SystemPackageV1 } | CommandFailure {
  const { document, assessment } = assessSystem(draft.document);
  if (document === null || !assessment.valid) return invalidPackage(assessment.diagnostics);
  const compiled = compileDocument(document, { systemId: system.systemId, versionId, semanticVersion });
  if (!compiled.ok) return invalidPackage(compiled.diagnostics.map(toFinding));
  return { ok: true, package: compiled.value };
}
