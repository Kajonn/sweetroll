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

export function hasScope(principal: Principal, scope: Scope): boolean {
  return principal.scopes.has(scope);
}

export function isScope(value: string): value is Scope {
  return (ALL_SCOPES as ReadonlySet<string>).has(value);
}
