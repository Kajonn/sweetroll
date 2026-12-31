import { developmentRoutes, identityRoutes, type Session } from "@sweetroll/contracts";
import type { Identity, TokenMetadata } from "../identity/identity.ts";
import { SUGGESTED_DEV_CODES } from "../identity/provider.ts";
import { updatePreferences } from "../identity/update-preferences.ts";
import { type Kernel, runCommand } from "../kernel/command.ts";
import type { AuthSettings } from "../platform/config.ts";
import { commandResult, splitCommand } from "./commands.ts";
import { clearSessionCookie, sessionCookieName, setSessionCookie } from "./cookies.ts";
import { HttpError } from "./errors.ts";
import type { Mount } from "./router.ts";

type SignInDependencies = { identity: Identity; auth: AuthSettings };
export type IdentityRouteDependencies = SignInDependencies & {
  kernel: Kernel;
  /** Whether this server prepares throws of simulated dice, which clients ask when they start. */
  simulatedDice: boolean;
};

function tokenJson(token: TokenMetadata) {
  return {
    id: token.id,
    label: token.label,
    scopes: [...token.scopes],
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt.toISOString(),
  };
}

/** Sign-in with a test code. Served only where development sign-in is on. */
export function registerDevelopmentRoutes(mount: Mount, deps: SignInDependencies): void {
  const { identity, auth } = deps;

  mount(developmentRoutes.signIn, async ({ body, request, reply }) => {
    const result = await identity.signIn(body, request.sessionToken);
    if (!result.ok) {
      throw result.reason === "invalid_code"
        ? new HttpError("bad_request", "The authorization code is invalid or expired.")
        : new HttpError("forbidden", "This account cannot sign in.");
    }
    const { userId, sessionId, token, expiresAt } = result.session;
    const cookieName = sessionCookieName(auth.cookieSecure);
    reply.header("set-cookie", setSessionCookie(cookieName, token, expiresAt, auth.cookieSecure));
    return { userId, sessionId, expiresAt: expiresAt.toISOString() };
  });

  mount(developmentRoutes.listSignInCodes, async () => ({ codes: [...SUGGESTED_DEV_CODES] }));
}

export function registerIdentityRoutes(mount: Mount, deps: IdentityRouteDependencies): void {
  const { identity, auth, kernel, simulatedDice } = deps;

  // One call gives a starting client everything about the signed-in person.
  mount(identityRoutes.readSession, async ({ principal, request }): Promise<Session> => {
    const user = principal && (await identity.loadUser(principal.userId));
    if (principal === undefined || user === undefined) {
      return { state: request.sessionState === "session_expired" ? "session_expired" : "anonymous" };
    }
    return {
      state: "authenticated",
      via: principal.via,
      scopes: [...principal.scopes],
      user: { id: user.id, displayName: user.displayName, locale: user.locale },
      preferences: user.preferences,
      simulatedDice,
    };
  });

  mount(identityRoutes.signOut, async ({ request, reply }) => {
    if (request.sessionToken !== undefined) await identity.signOut(request.sessionToken);
    reply.header("set-cookie", clearSessionCookie(sessionCookieName(auth.cookieSecure), auth.cookieSecure));
    return undefined;
  });

  mount(identityRoutes.updatePreferences, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await runCommand(kernel, updatePreferences, principal, input, meta));
  });

  mount(identityRoutes.listTokens, async ({ principal }) => {
    const tokens = auth.personalTokens ? await identity.listTokens(principal.userId) : [];
    return { enabled: auth.personalTokens, tokens: tokens.map(tokenJson) };
  });

  mount(identityRoutes.issueToken, async ({ principal, body }) => {
    if (!auth.personalTokens) throw new HttpError("forbidden", "API tokens are turned off on this server.");
    const issued = await identity.issueToken(principal.userId, body);
    if (issued === undefined) {
      throw new HttpError("conflict", "You already have 20 active tokens. Revoke one first.");
    }
    return { ...tokenJson(issued), token: issued.token };
  });

  mount(identityRoutes.revokeToken, async ({ principal, params }) => {
    if (!(await identity.revokeToken(principal.userId, params.tokenId))) {
      throw new HttpError("not_found", "Not found.");
    }
    return undefined;
  });
}
