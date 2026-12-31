import type { Access, Lifecycle } from "@sweetroll/contracts";
import type { Feature } from "../../kernel/command.ts";
import type { AuditEntry } from "../../kernel/records.ts";
import { isForeignKeyViolation } from "../../platform/failures.ts";
import { detachSystemArt } from "./art.ts";
import { mayAuthor } from "./drafts.ts";
import {
  findSystem,
  findVersion,
  type SystemRecord,
  updateSystem,
  type VersionOfSystem,
  type VersionRecord,
} from "./records.ts";

// Changes to a system or extension as a whole. They set a state instead of
// adding something, so a retry is harmless and needs no key.

type OwnedSystem = { readonly system: SystemRecord };

export type ChangeSystem = {
  readonly systemId: string;
  readonly access?: Access;
  readonly lifecycle?: Lifecycle;
};

/** Shares, archives or recovers. Setting what is already set writes no audit record. */
export const changeSystem: Feature<ChangeSystem, OwnedSystem, SystemRecord, SystemRecord> = {
  kind: "system.change",
  scope: "systems:write",
  idempotency: "optional",
  async load(tx, { systemId }) {
    const system = await findSystem(tx, systemId, { lock: true });
    return system && { system };
  },
  canAccess: mayAuthor,
  decide({ system }, command, { now }) {
    const { access = system.access, lifecycle = system.lifecycle } = command;
    const audit: AuditEntry[] = [];
    const record = (kind: string, details?: Record<string, unknown>) =>
      audit.push({ scopeType: "system", scopeId: system.systemId, kind, ...(details && { details }) });
    if (access !== system.access) record("system_sharing_changed", { from: system.access, to: access });
    if (lifecycle !== system.lifecycle) {
      record(lifecycle === "archived" ? "system_archived" : "system_restored");
    }
    const next = audit.length === 0 ? system : { ...system, access, lifecycle, updatedAt: now.toISOString() };
    return { ok: true, change: next, result: next, audit };
  },
  async save(tx, { system }, next) {
    if (next !== system) await updateSystem(tx, next);
  },
};

export const deprecateVersion: Feature<
  { readonly versionId: string },
  VersionOfSystem,
  VersionRecord,
  VersionRecord
> = {
  kind: "version.deprecate",
  scope: "systems:write",
  idempotency: "optional",
  async load(tx, { versionId }) {
    const found = await findVersion(tx, versionId);
    if (found === undefined) return undefined;
    const system = await findSystem(tx, found.system.systemId, { lock: true });
    // Read again under the lock, so that two requests do not both audit.
    return system && (await findVersion(tx, versionId));
  },
  canAccess: mayAuthor,
  decide({ version }) {
    const next: VersionRecord = { ...version, lifecycle: "deprecated" };
    const audit = {
      scopeType: "system",
      scopeId: version.systemId,
      kind: "version_deprecated",
      details: { versionId: version.versionId },
    };
    return { ok: true, change: next, result: next, audit: version.lifecycle === "deprecated" ? [] : [audit] };
  },
  async save(tx, { version }, next) {
    if (version.lifecycle === next.lifecycle) return;
    await tx.query("UPDATE system_versions SET lifecycle = $2 WHERE id = $1", [
      next.versionId,
      next.lifecycle,
    ]);
  },
};

/** Deletes a system that nothing uses. `dropped` receives the art to release after the commit. */
export function deleteSystem(
  dropped: string[],
): Feature<{ readonly systemId: string }, OwnedSystem, null, { systemId: string }> {
  return {
    kind: "system.delete",
    scope: "systems:write",
    idempotency: "optional",
    load: changeSystem.load,
    canAccess: mayAuthor,
    decide: ({ system: { systemId, kind, name } }) => ({
      ok: true,
      change: null,
      result: { systemId },
      audit: [{ scopeType: "system", scopeId: systemId, kind: `${kind}_deleted`, details: { name } }],
    }),
    async save(tx, { system: { systemId } }) {
      const art = await detachSystemArt(tx, systemId);
      try {
        await tx.query("DELETE FROM systems WHERE id = $1", [systemId]);
      } catch (error) {
        // Whatever is built on a system refers to it, and the database knows every such reference.
        if (!isForeignKeyViolation(error)) throw error;
        return {
          ok: false,
          code: "conflict",
          message: "Something still uses this system. Archive it instead.",
        };
      }
      dropped.push(...art);
    },
  };
}
