import { randomUUID } from "node:crypto";
import type {
  Extension,
  ExtensionAssessment,
  ExtensionVersion,
  ExtensionWorkspace,
} from "@sweetroll/contracts";
import { compileExtensionDocument } from "@sweetroll/rules/authoring";
import {
  decodeExtensionDocument,
  type ExtensionDocumentV1,
  type ExtensionPackageV1,
  type PackageDiagnostic,
  type SystemPackageV1,
} from "@sweetroll/rules/package";
import {
  type CommandFailure,
  type CommandMeta,
  type CommandResult,
  failure,
  findReplay,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { mayUseVersion } from "../../policy/systems.ts";
import { invalidPackage, toFinding } from "../systems/assess.ts";
import { createWithDraft, stillThere } from "../systems/create.ts";
import { type OpenDraft, saveDraft, sourceChecksum } from "../systems/drafts.ts";
import { type PublishRequest, publishDraft } from "../systems/publish.ts";
import {
  type DraftRecord,
  findSystem,
  findVersion,
  latestVersions,
  listExtensionsOf,
  listVersions,
  type Page,
  type SystemRecord,
  type VersionRecord,
} from "../systems/records.ts";
import { notFound, type SystemServices } from "../systems/services.ts";
import { checkSaveRevision, openDraft } from "../systems/workspace.ts";

// Extensions: packages of item templates built on a published version of a
// system. They are stored and published like systems; what differs is that a
// draft is checked against its base version.

const extensionJson = (principal: Principal, extension: SystemRecord): Extension => ({
  extensionId: extension.systemId,
  baseSystemId: extension.baseSystemId as string,
  name: extension.name,
  access: extension.access,
  lifecycle: extension.lifecycle,
  owned: extension.ownerId === principal.userId,
  createdAt: extension.createdAt,
  updatedAt: extension.updatedAt,
});

const versionJson = ({ systemId, baseVersionId, ...version }: VersionRecord): ExtensionVersion => ({
  ...version,
  extensionId: systemId,
  builtAgainstVersionId: baseVersionId as string,
});

const workspaceJson = (
  principal: Principal,
  extension: SystemRecord,
  draft: DraftRecord,
  versions: readonly VersionRecord[],
  assessment: ExtensionAssessment,
): ExtensionWorkspace => ({
  extension: extensionJson(principal, extension),
  draft: {
    revision: draft.revision,
    document: draft.document as ExtensionDocumentV1,
    baseVersionId: draft.baseVersionId as string,
    sourceChecksum: draft.sourceChecksum,
    // Only the owner can change a draft.
    updatedBy: extension.ownerId as string,
    updatedAt: draft.updatedAt,
  },
  versions: versions.map(versionJson),
  assessment,
});

/** A published version of this system that the person may build on. */
async function usableBase(
  services: SystemServices,
  principal: Principal,
  systemId: string | null,
  versionId: string | null,
): Promise<SystemPackageV1 | undefined> {
  const found = versionId === null ? undefined : await findVersion(services.pool, versionId);
  if (found === undefined || found.system.kind !== "system" || found.system.systemId !== systemId) {
    return undefined;
  }
  if (!mayUseVersion(principal, found.system, found.version)) return undefined;
  return (await services.packages.loadSystem(found.version.versionId)) ?? undefined;
}

type Identity = { extensionId: string; versionId: string; semanticVersion: string };
type Compiled =
  | { ok: true; package: ExtensionPackageV1; warnings: PackageDiagnostic[] }
  | { ok: false; diagnostics: PackageDiagnostic[] };

function compile(document: unknown, base: SystemPackageV1, identity: Identity): Compiled {
  const decoded = decodeExtensionDocument(document);
  if (!decoded.ok) return decoded;
  const compiled = compileExtensionDocument(decoded.value, base, identity);
  return compiled.ok ? { ok: true, ...compiled.value } : compiled;
}

const findings = (diagnostics: readonly PackageDiagnostic[]) =>
  diagnostics.map(({ code, path, message }) => ({ code, path, message }));

/** Checks a draft against its base version, also one that may no longer be used for something new. */
async function assess(
  services: SystemServices,
  document: unknown,
  baseVersionId: string | null,
): Promise<ExtensionAssessment> {
  const base = baseVersionId === null ? null : await services.packages.loadSystem(baseVersionId);
  if (base === null) throw new Error("An extension draft has no base version");
  const compiled = compile(document, base, {
    extensionId: randomUUID(),
    versionId: randomUUID(),
    semanticVersion: "0.0.0",
  });
  return compiled.ok
    ? { ok: true, diagnostics: [], warnings: findings(compiled.warnings) }
    : { ok: false, diagnostics: findings(compiled.diagnostics), warnings: [] };
}

export async function listExtensions(
  services: SystemServices,
  principal: Principal,
  systemId: string,
  page: Page,
) {
  const system = await findSystem(services.pool, systemId);
  if (system?.kind !== "system") return undefined;
  if (system.ownerId !== null && system.ownerId !== principal.userId && system.access === "private") {
    return undefined;
  }
  const { systems, nextCursor } = await listExtensionsOf(services.pool, systemId, principal.userId, page);
  const latest = await latestVersions(
    services.pool,
    systems.map((extension) => extension.systemId),
  );
  return {
    extensions: systems.map((extension) => {
      const version = latest.get(extension.systemId);
      return { ...extensionJson(principal, extension), latestVersion: version ? versionJson(version) : null };
    }),
    nextCursor,
  };
}

export async function createExtension(
  services: SystemServices,
  principal: Principal,
  request: { readonly systemId: string; readonly baseVersionId: string; readonly name: string },
  meta: CommandMeta,
): Promise<CommandResult<ExtensionWorkspace>> {
  const create = createWithDraft<ExtensionWorkspace>("extension");
  const replayed = await findReplay<ExtensionWorkspace>(services, create, principal, request, meta);
  if (replayed !== undefined) {
    return stillThere(services, replayed, (result) => result.extension.extensionId);
  }
  const base = await usableBase(services, principal, request.systemId, request.baseVersionId);
  if (base === undefined) return notFound;
  const document: ExtensionDocumentV1 = {
    schemaVersion: "2.0",
    metadata: { name: request.name.trim(), description: "", language: base.language },
    expressions: [],
    templates: [],
  };
  const valid: ExtensionAssessment = { ok: true, diagnostics: [], warnings: [] };
  return runCommand(
    services.kernel,
    create,
    principal,
    {
      request,
      systemId: randomUUID(),
      baseSystemId: request.systemId,
      baseVersionId: request.baseVersionId,
      document,
      answer: ({ system, draft }) => workspaceJson(principal, system, draft, [], valid),
    },
    meta,
  );
}

export async function readExtension(
  services: SystemServices,
  principal: Principal,
  extensionId: string,
): Promise<ExtensionWorkspace | undefined> {
  const open = await openDraft(services, principal, extensionId, { kind: "extension", right: "read" });
  if (open === undefined) return undefined;
  const { system, draft } = open;
  const assessment = await assess(services, draft.document, draft.baseVersionId);
  return workspaceJson(principal, system, draft, await listVersions(services.pool, extensionId), assessment);
}

const WRONG_SHAPE = new Set(["invalid_schema", "invalid_json"]);

export async function saveExtensionDraft(
  services: SystemServices,
  principal: Principal,
  request: { readonly extensionId: string; readonly document: unknown; readonly baseVersionId?: string },
  meta: CommandMeta,
): Promise<CommandResult<ExtensionWorkspace>> {
  const { extensionId, baseVersionId } = request;
  const open = await openDraft(services, principal, extensionId, { kind: "extension", right: "author" });
  if (open === undefined) return notFound;
  const stale = checkSaveRevision(open.draft, meta);
  if (stale !== undefined) return stale;
  if (baseVersionId !== undefined && baseVersionId !== open.draft.baseVersionId) {
    const base = await usableBase(services, principal, open.system.baseSystemId, baseVersionId);
    if (base === undefined) {
      return failure("bad_request", "The base version is not a version of this system that you may use.");
    }
  }
  const decoded = decodeExtensionDocument(request.document);
  if (!decoded.ok && decoded.diagnostics.some(({ code }) => WRONG_SHAPE.has(code))) {
    return invalidPackage(decoded.diagnostics.map(toFinding), "This is not an extension document.");
  }
  // It has the right shape; what else is wrong with it is saved and reported.
  const document = request.document as ExtensionDocumentV1;

  const dropped: string[] = [];
  const outcome = await runCommand(
    services.kernel,
    saveDraft(dropped),
    principal,
    {
      systemId: extensionId,
      kind: "extension",
      document,
      sourceChecksum: sourceChecksum(document),
      ...(baseVersionId !== undefined && { baseVersionId }),
    },
    meta,
  );
  if (!outcome.ok) return outcome;
  await services.assets.release(dropped);
  const { system, draft } = outcome.result;
  const assessment = await assess(services, document, draft.baseVersionId);
  const versions = await listVersions(services.pool, extensionId);
  return {
    ...outcome,
    result: workspaceJson(principal, system, { ...draft, document }, versions, assessment),
  };
}

export async function compileExtension(
  services: SystemServices,
  principal: Principal,
  { system, draft }: OpenDraft,
  versionId: string,
  semanticVersion: string,
): Promise<(Compiled & { ok: true }) | CommandFailure> {
  const base = await usableBase(services, principal, system.baseSystemId, draft.baseVersionId);
  if (base === undefined) {
    return failure("conflict", "The base version can no longer be used. Choose another base version.");
  }
  const compiled = compile(draft.document, base, {
    extensionId: system.systemId,
    versionId,
    semanticVersion,
  });
  return compiled.ok ? compiled : invalidPackage(compiled.diagnostics.map(toFinding));
}

export async function previewExtension(
  services: SystemServices,
  principal: Principal,
  extensionId: string,
): Promise<
  CommandResult<{
    baseVersionId: string;
    package: ExtensionPackageV1;
    warnings: ExtensionAssessment["warnings"];
  }>
> {
  const open = await openDraft(services, principal, extensionId, { kind: "extension", right: "author" });
  if (open === undefined) return notFound;
  const compiled = await compileExtension(services, principal, open, randomUUID(), "0.0.0");
  if (!compiled.ok) return compiled;
  const result = {
    baseVersionId: open.draft.baseVersionId as string,
    package: compiled.package,
    warnings: findings(compiled.warnings),
  };
  return { ok: true, result, replayed: false };
}

export async function publishExtension(
  services: SystemServices,
  principal: Principal,
  extensionId: string,
  request: PublishRequest,
  meta: CommandMeta,
): Promise<CommandResult<ExtensionVersion & { package: ExtensionPackageV1 }>> {
  const outcome = await publishDraft(
    services,
    principal,
    {
      systemId: extensionId,
      kind: "extension",
      compile: (open, versionId, semanticVersion) =>
        compileExtension(services, principal, open, versionId, semanticVersion),
    },
    request,
    meta,
  );
  if (!outcome.ok) return outcome;
  const pkg = await services.packages.loadExtension(outcome.result.versionId);
  if (pkg === null) return notFound;
  return { ...outcome, result: { ...versionJson(outcome.result), package: pkg } };
}
