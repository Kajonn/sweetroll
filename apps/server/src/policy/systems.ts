import type { Access, Lifecycle } from "@sweetroll/contracts";
import { hasScope, type Principal } from "../kernel/principal.ts";

// Who may do what with a system or an extension. One pure function, used by
// every route; a right that is false reads as `not_found`, so nobody learns
// about a system they may not know.

export type SystemFacts = {
  /** Null for a starter template. */
  readonly ownerId: string | null;
  readonly access: Access;
  readonly lifecycle: Lifecycle;
};

export type SystemRights = {
  /** Read the draft, the list of versions and the export. */
  readonly read: boolean;
  /** Change, publish, share, archive and delete. */
  readonly author: boolean;
  /** Start a system of one's own from a version. */
  readonly clone: boolean;
  /** Find it in a list. */
  readonly discover: boolean;
  /** Use its published versions, including by a known link. */
  readonly use: boolean;
};

export function systemRights(principal: Principal, system: SystemFacts): SystemRights {
  const owner = system.ownerId === principal.userId;
  const active = system.lifecycle === "active";
  const mayWrite = hasScope(principal, "systems:write");
  return {
    read: owner && hasScope(principal, "systems:read"),
    author: owner && mayWrite,
    clone: (owner || system.ownerId === null) && mayWrite,
    discover: active && (owner || system.access === "public"),
    use: active && (owner || system.access !== "private"),
  };
}

export type VersionLifecycle = "published" | "deprecated";

/** A deprecated version stays with whoever uses it, but takes no new use. */
export const mayUseVersion = (
  principal: Principal,
  system: SystemFacts,
  version: { readonly lifecycle: VersionLifecycle },
): boolean => version.lifecycle === "published" && systemRights(principal, system).use;
