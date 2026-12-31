import type {
  Composition,
  CompositionChange,
  CompositionDescription,
  CompositionOptions,
  ExtensionChoice,
  VersionChoice,
} from "@sweetroll/contracts";
import { canonicalComposition, sameComposition } from "@sweetroll/rules";
import { type CommandResult, failure, type Rejection } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { mayUseVersion } from "../../policy/systems.ts";
import {
  findVersion,
  latestVersions,
  listExtensionsOf,
  listVersions,
  type SystemRecord,
  type VersionOfSystem,
  type VersionRecord,
} from "./records.ts";
import { notFound } from "./services.ts";

// The rules that something is played with: a version of a system with versions
// of its extensions. Which of them a person may use, and how one set of rules
// becomes another, a single step at a time.

/** A version of a system that the person may put something on. */
export async function usableSystemVersion(
  tx: Queryable,
  principal: Principal,
  versionId: string,
): Promise<VersionOfSystem | undefined> {
  const found = await findVersion(tx, versionId);
  return found?.system.kind === "system" && mayUseVersion(principal, found.system, found.version)
    ? found
    : undefined;
}

/** An extension of this system that the person may use, by the version of it that `ref` names. */
export async function usableExtensionVersion(
  tx: Queryable,
  principal: Principal,
  systemId: string,
  ref: Composition["extensions"][number],
): Promise<VersionOfSystem | undefined> {
  const found = await findVersion(tx, ref.versionId);
  return found !== undefined &&
    found.system.systemId === ref.extensionId.toLowerCase() &&
    found.system.baseSystemId === systemId &&
    mayUseVersion(principal, found.system, found.version)
    ? found
    : undefined;
}

export type OfferedExtension = { readonly extension: SystemRecord; readonly version: VersionRecord };

const MAX_OFFERED = 100;

/** The person's own extensions of a system and the public ones, each at its latest version. */
export async function offeredExtensions(
  tx: Queryable,
  principal: Principal,
  systemId: string,
): Promise<OfferedExtension[]> {
  const { systems } = await listExtensionsOf(tx, systemId, principal.userId, { limit: MAX_OFFERED });
  const active = systems.filter(({ lifecycle }) => lifecycle === "active");
  const latest = await latestVersions(
    tx,
    active.map((extension) => extension.systemId),
  );
  return active.flatMap((extension) => {
    const version = latest.get(extension.systemId);
    return version === undefined ? [] : [{ extension, version }];
  });
}

/** The versions that `wanted` names, as the database spells them, when the person may use every one. */
export async function usableComposition(
  tx: Queryable,
  principal: Principal,
  wanted: Composition,
): Promise<CommandResult<Composition>> {
  const refs = wanted.extensions;
  if (new Set(refs.map((ref) => ref.extensionId.toLowerCase())).size !== refs.length) {
    return failure("bad_request", "Use one version of each extension.");
  }
  const base = await usableSystemVersion(tx, principal, wanted.systemVersionId);
  if (base === undefined) return notFound;
  const extensions: Composition["extensions"] = [];
  for (const ref of refs) {
    const found = await usableExtensionVersion(tx, principal, base.system.systemId, ref);
    if (found === undefined) return notFound;
    extensions.push({ extensionId: found.system.systemId, versionId: found.version.versionId });
  }
  const composition = canonicalComposition({ systemVersionId: base.version.versionId, extensions });
  return { ok: true, replayed: false, result: composition };
}

/** Holds the versions and their systems in place, so that they cannot be deleted before something names them. */
export async function holdVersions(
  tx: Queryable,
  { systemVersionId, extensions }: Composition,
): Promise<void> {
  const versionIds = [systemVersionId, ...extensions.map(({ versionId }) => versionId)];
  // Systems before versions, in the order in which deleting a system locks them.
  await tx.query(
    `SELECT 1 FROM systems WHERE id IN (SELECT system_id FROM system_versions WHERE id = ANY($1))
     ORDER BY id FOR KEY SHARE`,
    [versionIds],
  );
  await tx.query("SELECT 1 FROM system_versions WHERE id = ANY($1) ORDER BY id FOR KEY SHARE", [versionIds]);
}

type ExtensionRef = Composition["extensions"][number];

const refused = (code: Rejection["code"], message: string): { ok: false; refusal: Rejection } => ({
  ok: false,
  refusal: { ok: false, code, message },
});

/** The composition with its IDs and order as the database has them; null when an extension is in it twice. */
function normalized({ systemVersionId, extensions }: Composition): Composition | null {
  const refs = extensions.map(({ extensionId, versionId }) => ({
    extensionId: extensionId.toLowerCase(),
    versionId: versionId.toLowerCase(),
  }));
  if (new Set(refs.map(({ extensionId }) => extensionId)).size !== refs.length) return null;
  return canonicalComposition({ systemVersionId: systemVersionId.toLowerCase(), extensions: refs });
}

/**
 * The one step that leads from `current` to `wanted`. The rules from before
 * the last change can always be gone back to, whatever that changes.
 */
export function stepTo(
  wanted: Composition,
  current: Composition,
  previous: Composition | null,
): { ok: true; target: Composition; change: CompositionChange } | { ok: false; refusal: Rejection } {
  const target = normalized(wanted);
  if (target === null) return refused("bad_request", "Use one version of each extension.");
  if (sameComposition(current, target)) return refused("unprocessable", "These rules are used already.");
  if (previous !== null && sameComposition(previous, target)) {
    return { ok: true, target, change: { kind: "revert" } };
  }
  const steps: CompositionChange[] = [];
  if (current.systemVersionId !== target.systemVersionId) {
    const { systemVersionId: fromVersionId } = current;
    steps.push({ kind: "system_upgrade", fromVersionId, toVersionId: target.systemVersionId });
  }
  const versions = ({ extensions }: Composition) =>
    new Map(extensions.map(({ extensionId, versionId }) => [extensionId, versionId]));
  const [before, after] = [versions(current), versions(target)];
  for (const [extensionId, versionId] of after) {
    const fromVersionId = before.get(extensionId);
    if (fromVersionId === undefined) steps.push({ kind: "extension_add", extensionId, versionId });
    else if (fromVersionId !== versionId) {
      steps.push({ kind: "extension_upgrade", extensionId, fromVersionId, toVersionId: versionId });
    }
  }
  for (const [extensionId, versionId] of before) {
    if (!after.has(extensionId)) steps.push({ kind: "extension_remove", extensionId, versionId });
  }
  const [change, ...more] = steps;
  return change === undefined || more.length > 0
    ? refused("bad_request", "Change one part of the rules at a time: the base version, or one extension.")
    : { ok: true, target, change };
}

/** The versions after this one that the person may move to, newest first. */
async function laterVersions(
  tx: Queryable,
  principal: Principal,
  { system, version }: VersionOfSystem,
): Promise<VersionRecord[]> {
  const versions = await listVersions(tx, system.systemId);
  const later = versions.slice(
    0,
    versions.findIndex(({ versionId }) => versionId === version.versionId),
  );
  return later.filter((candidate) => mayUseVersion(principal, system, candidate));
}

/** Whether the person may take this step. What is in use already takes no permission to leave or go back to. */
export async function mayTakeStep(
  tx: Queryable,
  principal: Principal,
  current: Composition,
  change: CompositionChange,
): Promise<boolean> {
  switch (change.kind) {
    case "revert":
    case "extension_remove":
      return true;
    case "system_upgrade":
    case "extension_upgrade": {
      const from = await findVersion(tx, change.fromVersionId);
      const later = from ? await laterVersions(tx, principal, from) : [];
      return later.some(({ versionId }) => versionId === change.toVersionId);
    }
    case "extension_add": {
      const base = await findVersion(tx, current.systemVersionId);
      return (
        base !== undefined &&
        (await usableExtensionVersion(tx, principal, base.system.systemId, change)) !== undefined
      );
    }
  }
}

const versionChoice = (version: VersionRecord): VersionChoice => ({
  versionId: version.versionId,
  systemId: version.systemId,
  semanticVersion: version.semanticVersion,
  releaseNotes: version.releaseNotes,
  createdAt: version.createdAt,
});

const extensionChoice = (
  { systemId, name }: SystemRecord,
  version: VersionRecord,
  upgrades: readonly VersionRecord[] = [],
): ExtensionChoice => ({
  extensionId: systemId,
  name,
  version: versionChoice(version),
  upgrades: upgrades.map(versionChoice),
});

/** A version that something uses. It cannot be deleted while it is used. */
async function versionInUse(tx: Queryable, versionId: string): Promise<VersionOfSystem> {
  const found = await findVersion(tx, versionId);
  if (found === undefined) throw new Error(`Version ${versionId} is in use and cannot be found.`);
  return found;
}

/** What the rules of something are now, and every step that the person can take from there. */
export async function readCompositionOptions(
  tx: Queryable,
  principal: Principal,
  current: Composition,
  previous: Composition | null,
): Promise<CompositionOptions> {
  const extensionsOf = (refs: readonly ExtensionRef[], upgradesOf: typeof laterVersions) =>
    Promise.all(
      refs.map(async ({ versionId }) => {
        const found = await versionInUse(tx, versionId);
        return extensionChoice(found.system, found.version, await upgradesOf(tx, principal, found));
      }),
    );
  async function describePrevious({
    systemVersionId,
    extensions,
  }: Composition): Promise<CompositionDescription> {
    const [base, choices] = await Promise.all([
      versionInUse(tx, systemVersionId),
      extensionsOf(extensions, async () => []),
    ]);
    return { systemVersion: versionChoice(base.version), extensions: choices };
  }

  const base = await versionInUse(tx, current.systemVersionId);
  const [extensions, revertTo, systemUpgrades, offered] = await Promise.all([
    extensionsOf(current.extensions, laterVersions),
    previous && describePrevious(previous),
    laterVersions(tx, principal, base),
    offeredExtensions(tx, principal, base.system.systemId),
  ]);
  const used = new Set(current.extensions.map(({ extensionId }) => extensionId));
  return {
    current: { systemVersion: versionChoice(base.version), extensions },
    revertTo,
    systemUpgrades: systemUpgrades.map(versionChoice),
    available: offered
      .filter(({ extension }) => !used.has(extension.systemId))
      .map(({ extension, version }) => extensionChoice(extension, version)),
  };
}
