import { type Static, Type } from "@sinclair/typebox";
import type { FastifyInstance } from "fastify";
import type { Identity, TokenMetadata } from "../identity/identity.ts";
import { PreferencesPatchSchema } from "../identity/preferences.ts";
import { SUGGESTED_DEV_CODES } from "../identity/provider.ts";
import { updatePreferences } from "../identity/update-preferences.ts";
import { type Kernel, runCommand } from "../kernel/command.ts";
import { SCOPES } from "../kernel/principal.ts";
import type { AuthSettings } from "../platform/config.ts";
import { sendCommandResult, splitCommand } from "./commands.ts";
import { clearSessionCookie, sessionCookieName, setSessionCookie } from "./cookies.ts";
import { HttpError } from "./errors.ts";
import { requirePrincipal, requireSession } from "./principal.ts";

export type IdentityRouteDependencies = { identity: Identity; auth: AuthSettings; kernel: Kernel };

const IdempotencyKey = Type.String({ minLength: 1, maxLength: 200 });

const SignInBody = Type.Object(
  {
    code: Type.String({ minLength: 1, maxLength: 2048 }),
    redirectUri: Type.String({ minLength: 1, maxLength: 2048 }),
  },
  { additionalProperties: false },
);

const PreferencesBody = Type.Composite(
  [Type.Object({ idempotencyKey: IdempotencyKey }), PreferencesPatchSchema],
  {
    additionalProperties: false,
  },
);

const IssueTokenBody = Type.Object(
  {
    label: Type.String({ minLength: 1, maxLength: 80, pattern: "\\S" }),
    scopes: Type.Array(Type.Union(SCOPES.map((scope) => Type.Literal(scope))), {
      minItems: 1,
      maxItems: SCOPES.length,
      uniqueItems: true,
    }),
    expiresInDays: Type.Integer({ minimum: 1, maximum: 90 }),
  },
  { additionalProperties: false },
);

const TokenParams = Type.Object({ tokenId: Type.String({ format: "uuid" }) });

function tokenJson(token: TokenMetadata) {
  return {
    id: token.id,
    label: token.label,
    scopes: token.scopes,
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt.toISOString(),
  };
}

export function registerIdentityRoutes(api: FastifyInstance, deps: IdentityRouteDependencies): void {
  const { identity, auth, kernel } = deps;
  const cookieName = sessionCookieName(auth.cookieSecure);

  if (auth.mode !== "locked") {
    api.post<{ Body: Static<typeof SignInBody> }>(
      "/dev/signin",
      { schema: { body: SignInBody } },
      async (request, reply) => {
        const result = await identity.signIn(request.body, request.sessionToken);
        if (!result.ok) {
          throw result.reason === "invalid_code"
            ? new HttpError("bad_request", "The authorization code is invalid or expired.")
            : new HttpError("forbidden", "This account cannot sign in.");
        }
        const { session } = result;
        reply.header(
          "set-cookie",
          setSessionCookie(cookieName, session.token, session.expiresAt, auth.cookieSecure),
        );
        return {
          userId: session.userId,
          sessionId: session.sessionId,
          expiresAt: session.expiresAt.toISOString(),
        };
      },
    );
    api.get("/dev/signin/codes", async () => ({ codes: SUGGESTED_DEV_CODES }));
  }

  // One call gives a starting client everything about the signed-in person.
  api.get("/v1/session", async (request) => {
    const principal = request.principal;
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
    };
  });

  api.delete("/v1/session", async (request, reply) => {
    if (request.sessionToken !== undefined) await identity.signOut(request.sessionToken);
    reply.header("set-cookie", clearSessionCookie(cookieName, auth.cookieSecure));
    return reply.code(204).send();
  });

  api.patch<{ Body: Static<typeof PreferencesBody> }>(
    "/v1/session/preferences",
    { schema: { body: PreferencesBody } },
    async (request, reply) => {
      const principal = requirePrincipal(request);
      const { meta, input } = splitCommand(request.body, request.id);
      const outcome = await runCommand(kernel, updatePreferences, principal, input, meta);
      return sendCommandResult(reply, outcome);
    },
  );

  api.get("/v1/personal-tokens", async (request) => {
    const principal = requireSession(request);
    const tokens = auth.personalTokens ? await identity.listTokens(principal.userId) : [];
    return { enabled: auth.personalTokens, tokens: tokens.map(tokenJson) };
  });

  api.post<{ Body: Static<typeof IssueTokenBody> }>(
    "/v1/personal-tokens",
    { schema: { body: IssueTokenBody }, bodyLimit: 4096 },
    async (request, reply) => {
      const principal = requireSession(request);
      if (!auth.personalTokens) throw new HttpError("forbidden", "API tokens are turned off on this server.");
      const issued = await identity.issueToken(principal.userId, request.body);
      if (issued === undefined) {
        throw new HttpError("conflict", "You already have 20 active tokens. Revoke one first.");
      }
      return reply.code(201).send({ ...tokenJson(issued), token: issued.token });
    },
  );

  api.delete<{ Params: Static<typeof TokenParams> }>(
    "/v1/personal-tokens/:tokenId",
    { schema: { params: TokenParams } },
    async (request, reply) => {
      const principal = requireSession(request);
      if (!(await identity.revokeToken(principal.userId, request.params.tokenId))) {
        throw new HttpError("not_found", "Not found.");
      }
      return reply.code(204).send();
    },
  );
}
