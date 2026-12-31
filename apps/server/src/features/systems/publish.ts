import { randomUUID } from "node:crypto";
import {
  type CompatibilityFinding,
  compareExtensionPackages,
  comparePackages,
} from "@sweetroll/rules/authoring";
import type { ExtensionPackageV1, SystemPackageV1 } from "@sweetroll/rules/package";
import {
  type CommandFailure,
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { attachArt, versionArt } from "./art.ts";
import { invalidPackage, toFinding } from "./assess.ts";
import { lockDraft, mayAuthor, type OpenDraft } from "./drafts.ts";
import { listVersions, type SystemKind, type VersionRecord } from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";
import { compileSystem, openDraft } from "./workspace.ts";

// Publishing. The draft is compiled and compared outside the transaction;
// under the lock the command checks that nothing it was compiled from or
// compared with has changed, and stores the version.

export type PublishRequest = {
  readonly semanticVersion: string;
  readonly releaseNotes: string;
  readonly acknowledgeBreaking: boolean;
};

type PublishedPackage = SystemPackageV1 | ExtensionPackageV1;

type Publish = {
  readonly systemId: string;
  readonly kind: SystemKind;
  readonly request: PublishRequest;
  readonly package: PublishedPackage;
  readonly sourceChecksum: string;
  readonly baseVersionId: string | null;
  /** The version that the package was compared with. */
  readonly comparedWith: string | null;
  readonly findings: readonly CompatibilityFinding[];
};

type VersionedDraft = OpenDraft & { readonly versions: readonly VersionRecord[] };
type NewVersion = {
  readonly version: VersionRecord;
  readonly package: PublishedPackage;
  readonly findings: readonly CompatibilityFinding[];
};

const ARCHIVED = "Recover the system before you publish a version.";

const receiptInput = (systemId: string, kind: SystemKind, request: PublishRequest) => ({
  systemId,
  kind,
  ...request,
});

const publishVersion: Feature<Publish, VersionedDraft, NewVersion, VersionRecord> = {
  kind: "system.publish",
  scope: "systems:write",
  receiptInput: ({ systemId, kind, request }) => receiptInput(systemId, kind, request),
  async load(tx, { systemId, kind }) {
    const open = await lockDraft(tx, systemId, kind);
    return open && { ...open, versions: await listVersions(tx, systemId) };
  },
  canAccess: mayAuthor,
  revision: ({ draft }) => draft.revision,
  decide({ system, draft, versions }, command, { now }) {
    const { semanticVersion, releaseNotes } = command.request;
    if (system.lifecycle === "archived") return { ok: false, code: "conflict", message: ARCHIVED };
    if (draft.sourceChecksum !== command.sourceChecksum || draft.baseVersionId !== command.baseVersionId) {
      return { ok: false, code: "conflict", message: "The draft changed while it was published. Try again." };
    }
    if (versions.some((version) => version.semanticVersion === semanticVersion)) {
      return { ok: false, code: "conflict", message: `Version ${semanticVersion} is already published.` };
    }
    if ((versions[0]?.versionId ?? null) !== command.comparedWith) {
      return {
        ok: false,
        code: "conflict",
        message: "Another version was published at the same time. Try again.",
      };
    }
    const version: VersionRecord = {
      versionId: command.package.versionId,
      systemId: system.systemId,
      semanticVersion,
      checksum: command.package.integrity.checksum,
      releaseNotes,
      lifecycle: "published",
      baseVersionId: command.baseVersionId,
      createdAt: now.toISOString(),
    };
    return {
      ok: true,
      change: { version, package: command.package, findings: command.findings },
      result: version,
      audit: [
        {
          scopeType: "system",
          scopeId: system.systemId,
          kind: "version_published",
          details: { versionId: version.versionId, semanticVersion },
        },
      ],
    };
  },
  async save(tx, _open, { version, package: pkg, findings }) {
    await tx.query(
      `INSERT INTO system_versions (id, system_id, semantic_version, checksum, package, release_notes,
         compatibility, base_version_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        version.versionId,
        version.systemId,
        version.semanticVersion,
        version.checksum,
        JSON.stringify(pkg),
        version.releaseNotes,
        JSON.stringify(findings),
        version.baseVersionId,
        version.createdAt,
      ],
    );
    await attachArt(tx, versionArt(version.versionId), pkg);
  },
};

const majorOf = (semanticVersion: string): number => Number(semanticVersion.split(".")[0]);

/** Compares with the version published last. A breaking change needs a word from the author and a higher major. */
function checkCompatibility(
  previous: { readonly version: VersionRecord; readonly package: PublishedPackage } | undefined,
  next: PublishedPackage,
  request: PublishRequest,
): { ok: true; findings: readonly CompatibilityFinding[] } | CommandFailure {
  if (previous === undefined) return { ok: true, findings: [] };
  const { compatible, findings } =
    "extensionId" in next
      ? compareExtensionPackages(previous.package as ExtensionPackageV1, next)
      : comparePackages(previous.package as SystemPackageV1, next);
  const raised = majorOf(request.semanticVersion) > majorOf(previous.version.semanticVersion);
  if (compatible || (request.acknowledgeBreaking && raised)) return { ok: true, findings };
  return invalidPackage(
    findings.map(toFinding),
    "This version breaks the one before it. Acknowledge that and raise the major version.",
  );
}

type Compile = (
  open: OpenDraft,
  versionId: string,
  semanticVersion: string,
) => Promise<{ ok: true; package: PublishedPackage } | CommandFailure>;

/** The way to a published version that systems and extensions share. */
export async function publishDraft(
  services: SystemServices,
  principal: Principal,
  target: { readonly systemId: string; readonly kind: SystemKind; readonly compile: Compile },
  request: PublishRequest,
  meta: CommandMeta,
): Promise<CommandResult<VersionRecord>> {
  const { systemId, kind } = target;
  const input = receiptInput(systemId, kind, request);
  const replayed = await findReplay<VersionRecord>(services, publishVersion, principal, input, meta);
  if (replayed !== undefined) return replayed;

  const open = await openDraft(services, principal, systemId, { kind, right: "author" });
  if (open === undefined) return notFound;
  if (open.system.lifecycle === "archived") return failure("conflict", ARCHIVED);
  if (open.draft.revision !== meta.expectedRevision) return staleRevision(open.draft.revision);
  const compiled = await target.compile(open, randomUUID(), request.semanticVersion);
  if (!compiled.ok) return compiled;

  const [latest] = await listVersions(services.pool, systemId);
  const loader = kind === "system" ? services.packages.loadSystem : services.packages.loadExtension;
  const latestPackage = latest === undefined ? null : await loader(latest.versionId);
  const previous =
    latest === undefined || latestPackage === null ? undefined : { version: latest, package: latestPackage };
  const compatibility = checkCompatibility(previous, compiled.package, request);
  if (!compatibility.ok) return compatibility;

  return runCommand(
    services.kernel,
    publishVersion,
    principal,
    {
      systemId,
      kind,
      request,
      package: compiled.package,
      sourceChecksum: open.draft.sourceChecksum,
      baseVersionId: open.draft.baseVersionId,
      comparedWith: latest?.versionId ?? null,
      findings: compatibility.findings,
    },
    meta,
  );
}

export const publishSystem = (
  services: SystemServices,
  principal: Principal,
  systemId: string,
  request: PublishRequest,
  meta: CommandMeta,
): Promise<CommandResult<VersionRecord>> =>
  publishDraft(
    services,
    principal,
    {
      systemId,
      kind: "system",
      compile: async (open, versionId, semanticVersion) => compileSystem(open, versionId, semanticVersion),
    },
    request,
    meta,
  );
