import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Identity } from "../identity/identity.ts";
import { type Principal, sessionPrincipal, tokenPrincipal } from "../kernel/principal.ts";
import type { AuthSettings } from "../platform/config.ts";
import { clearSessionCookie, readCookie, sessionCookieName } from "./cookies.ts";
import { HttpError } from "./errors.ts";

// Every API request resolves to at most one principal. A bearer token wins
// and cookies are then ignored; otherwise the session cookie is used, and a
// cookie-authenticated write must come from an allowed origin.

export type SessionState = "authenticated" | "anonymous" | "session_expired";

declare module "fastify" {
  interface FastifyRequest {
    principal: Principal | undefined;
    /** The session or token that the principal came with. */
    credentialId: string | undefined;
    sessionState: SessionState;
    /** The raw session cookie, for sign-in rotation and sign-out. */
    sessionToken: string | undefined;
  }
}

export type PrincipalDependencies = { identity: Identity; auth: AuthSettings };

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * A cookie write needs an Origin that is this host or an allowed origin. A
 * browser that sends no Origin must say `Sec-Fetch-Site: same-origin`.
 */
export function permitsCookieWrite(request: FastifyRequest, auth: AuthSettings): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return request.headers["sec-fetch-site"] === "same-origin";
  try {
    const source = new URL(origin);
    if (source.origin !== origin || (source.protocol !== "http:" && source.protocol !== "https:"))
      return false;
    if (auth.allowedOrigins.includes(origin)) return true;
    const host = request.headers.host;
    // Secure deployments terminate TLS in front of the server.
    const scheme = auth.cookieSecure ? "https" : request.protocol;
    return host !== undefined && origin === new URL(`${scheme}://${host}`).origin;
  } catch {
    return false;
  }
}

export function registerPrincipal(api: FastifyInstance, deps: PrincipalDependencies): void {
  const cookieName = sessionCookieName(deps.auth.cookieSecure);
  api.decorateRequest("principal", undefined);
  api.decorateRequest("credentialId", undefined);
  api.decorateRequest("sessionState", "anonymous");
  api.decorateRequest("sessionToken", undefined);

  api.addHook("onRequest", async (request, reply) => {
    const authorization = request.headers.authorization;
    if (authorization !== undefined) {
      if (!deps.auth.personalTokens) {
        throw new HttpError("unauthenticated", "API tokens are turned off on this server.");
      }
      const token = authorization.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : "";
      const resolved = token.length > 0 ? await deps.identity.resolveToken(token) : undefined;
      if (resolved === undefined) {
        throw new HttpError("unauthenticated", "The API token is invalid, expired or revoked.");
      }
      request.principal = tokenPrincipal(resolved.userId, resolved.scopes);
      request.credentialId = resolved.tokenId;
      request.sessionState = "authenticated";
      return;
    }

    const token = readCookie(request.headers.cookie, cookieName);
    if (token === undefined) return;
    if (!SAFE_METHODS.has(request.method) && !permitsCookieWrite(request, deps.auth)) {
      throw new HttpError("forbidden", "A same-origin request is required.");
    }
    request.sessionToken = token;
    let lookup: Awaited<ReturnType<Identity["resolveSession"]>>;
    try {
      lookup = await deps.identity.resolveSession(token);
    } catch (error) {
      // A failed lookup says nothing about the cookie, so it is kept.
      request.log.warn({ err: error }, "session lookup failed");
      reply.header("retry-after", "2");
      throw new HttpError("temporarily_unavailable", "Sign-in could not be checked. Try again.");
    }
    if (lookup.state === "authenticated") {
      request.principal = sessionPrincipal(lookup.userId);
      request.credentialId = lookup.sessionId;
      request.sessionState = "authenticated";
      return;
    }
    request.sessionState = lookup.state;
    reply.header("set-cookie", clearSessionCookie(cookieName, deps.auth.cookieSecure));
  });
}

export function requirePrincipal(request: FastifyRequest): Principal {
  if (request.principal === undefined) {
    throw new HttpError(
      "unauthenticated",
      request.sessionState === "session_expired"
        ? "Your session has expired. Sign in again."
        : "Sign in first.",
    );
  }
  return request.principal;
}

/** Account management that an API token may not do, such as issuing tokens. */
export function requireSession(request: FastifyRequest): Principal {
  const principal = requirePrincipal(request);
  if (principal.via !== "session") {
    throw new HttpError("forbidden", "This needs a browser session, not an API token.");
  }
  return principal;
}
