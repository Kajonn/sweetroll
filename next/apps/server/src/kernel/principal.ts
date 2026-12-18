// The one caller type. A browser session and a personal access token resolve
// to the same principal; only the scopes differ.

export const SCOPES = [
  "characters:read",
  "characters:write",
  "systems:read",
  "systems:write",
  "campaigns:read",
  "campaigns:write",
] as const;

export type Scope = (typeof SCOPES)[number];

export type Principal = {
  readonly userId: string;
  readonly via: "session" | "token";
  /** A browser session holds every scope; a token holds the scopes it was issued with. */
  readonly scopes: ReadonlySet<Scope>;
};

const ALL_SCOPES: ReadonlySet<Scope> = new Set(SCOPES);

export function sessionPrincipal(userId: string): Principal {
  return { userId, via: "session", scopes: ALL_SCOPES };
}

export function tokenPrincipal(userId: string, scopes: Iterable<Scope>): Principal {
  return { userId, via: "token", scopes: new Set(scopes) };
}

/**
 * A write scope includes read for the same area: write commands return the
 * resulting state, so a write-only token could never be kept from reading.
 */
export function hasScope(principal: Principal, scope: Scope): boolean {
  if (principal.scopes.has(scope)) return true;
  return scope.endsWith(":read") && principal.scopes.has(scope.replace(/:read$/, ":write") as Scope);
}

/** What a feature requires: a token scope, or a browser session for account settings. */
export type Access = Scope | "session";

export function allows(principal: Principal, access: Access): boolean {
  return access === "session" ? principal.via === "session" : hasScope(principal, access);
}

export function isScope(value: string): value is Scope {
  return (ALL_SCOPES as ReadonlySet<string>).has(value);
}
