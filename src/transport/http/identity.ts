import { Type, type TSchema } from "@sinclair/typebox";
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";

import type { AccountPreferences, Identity } from "../../identity/index.js";

const UUID_FORMAT = "uuid";

const MeResponseDto = Type.Union([
  Type.Object({
    state: Type.Literal("authenticated"),
    userId: Type.String({ format: UUID_FORMAT }),
    physicalDiceEnabled: Type.Optional(Type.Literal(true)),
  }),
  Type.Object({
    state: Type.Literal("anonymous"),
  }),
  Type.Object({
    state: Type.Literal("session_expired"),
  }),
]);

const ErrorEnvelopeDto = Type.Object({
  error: Type.Object({
    code: Type.String(),
    message: Type.String(),
  }),
  requestId: Type.String(),
});

const UnauthorizedEnvelopeDto = Type.Object({
  error: Type.Object({
    code: Type.Literal("unauthorized"),
    message: Type.String(),
  }),
  requestId: Type.String(),
});

const ThemeDefaultDto = Type.Union([
  Type.Literal("light"),
  Type.Literal("dark"),
  Type.Literal("system"),
]);

const DicePreferencesDto = {
  show_3d_dice: Type.Optional(Type.Boolean()),
  dice_color: Type.Optional(Type.String({ pattern: "^#[0-9A-Fa-f]{6}$" })),
};
const PreferencesResponseDto = Type.Object({
  theme_default: Type.Union([ThemeDefaultDto, Type.Null()]),
  ...DicePreferencesDto,
});

const PatchPreferencesBodyDto = Type.Object({
  theme_default: Type.Optional(Type.Union([ThemeDefaultDto, Type.Null()])),
  ...DicePreferencesDto,
});

export type BuildIdentityRoutesInput = {
  physicalDiceEnabled?: boolean;
  identity: Identity;
  cookieName: string;
  secure: boolean;
};

type HttpMethod = "get" | "post" | "put" | "patch" | "delete";
type RouteSchema = {
  body?: TSchema;
  params?: TSchema;
  querystring?: TSchema;
  response?: Record<string, TSchema>;
};

export type IdentityRouteDefinition = {
  method: HttpMethod;
  path: string;
  operationId: string;
  schema: RouteSchema;
};

export const identityRouteDefinitions: readonly IdentityRouteDefinition[] = [
  {
    method: "get",
    path: "/me",
    operationId: "get_me",
    schema: {
      response: {
        "200": MeResponseDto,
      },
    },
  },
  {
    method: "post",
    path: "/signout",
    operationId: "post_signout",
    schema: {
      response: {
        "204": Type.Null(),
        "403": ErrorEnvelopeDto,
      },
    },
  },
  {
    method: "get",
    path: "/me/preferences",
    operationId: "get_me_preferences",
    schema: {
      response: {
        "200": PreferencesResponseDto,
        "401": UnauthorizedEnvelopeDto,
      },
    },
  },
  {
    method: "patch",
    path: "/me/preferences",
    operationId: "patch_me_preferences",
    schema: {
      body: PatchPreferencesBodyDto,
      response: {
        "200": PreferencesResponseDto,
        "400": ErrorEnvelopeDto,
        "401": UnauthorizedEnvelopeDto,
      },
    },
  },
];

export const buildIdentityRoutes: (input: BuildIdentityRoutesInput) => FastifyPluginCallback =
  ({ identity, cookieName, secure, physicalDiceEnabled = false }) =>
  fp(async (app) => {
    app.addHook("onSend", async (request, reply) => {
      reply.header("x-request-id", request.id);
    });

    app.setErrorHandler((error: unknown, request, reply) => {
      const requestId = request.id;
      const err = error as { validation?: unknown; message?: string; statusCode?: number };
      if (err.validation !== undefined) {
        void reply.code(400).send({
          error: { code: "bad_request", message: err.message || "The request is invalid." },
          requestId,
        });
        return;
      }
      const status = err.statusCode ?? 500;
      if (status >= 500) request.log.error({ err: error, requestId }, "request failed");
      const code = status === 401 ? "unauthorized" : "internal";
      void reply.code(status).send({
        error: {
          code,
          message: status >= 500 ? "An internal error occurred." : err.message ?? "",
        },
        requestId,
      });
    });

    const clearCookieOptions = { httpOnly: true, sameSite: "lax" as const, path: "/", secure };

    app.get(
      "/me",
      { schema: { response: { "200": MeResponseDto } } },
      async (request) => {
        const auth = request.auth;
        // Expired sessions surface distinctly (with the dead cookie already
        // cleared by the auth hook) so the UI can offer re-auth. Anything
        // else unauthenticated stays anonymous.
        if (auth.state === "authenticated") {
          return {
            state: "authenticated" as const,
            userId: auth.actorId,
            ...(physicalDiceEnabled && { physicalDiceEnabled: true as const }),
          };
        }
        if (auth.state === "session_expired") {
          return { state: "session_expired" as const };
        }
        return { state: "anonymous" as const };
      },
    );

    app.post(
      "/signout",
      { schema: { response: { "204": Type.Null(), "403": ErrorEnvelopeDto } } },
      async (request, reply) => {
        const token = request.cookies[cookieName];
        if (token !== undefined && token.length > 0) {
          await identity.signOut(token);
          reply.clearCookie(cookieName, clearCookieOptions);
        }
        return reply.code(204).send();
      },
    );

    const requireActor = async (
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<string | null> => {
      const auth = request.auth;
      // Expired sessions are still unauthenticated: preferences stay 401 so
      // the Task 4 anonymous handling applies unchanged.
      if (auth.state !== "authenticated") {
        await reply.code(401).send({
          error: { code: "unauthorized", message: "Authentication is required." },
          requestId: request.id,
        });
        return null;
      }
      return auth.actorId;
    };

    app.get(
      "/me/preferences",
      { schema: { response: { "200": PreferencesResponseDto, "401": UnauthorizedEnvelopeDto } } },
      async (request, reply) => {
        const actorId = await requireActor(request, reply);
        if (actorId === null) return;
        const result = await identity.getPreferences(actorId);
        if (!result.ok) {
          return reply.code(500).send({
            error: { code: result.error.code, message: result.error.message },
            requestId: request.id,
          });
        }
        return physicalDiceEnabled ? result.value : { theme_default: result.value.theme_default };
      },
    );

    app.patch(
      "/me/preferences",
      {
        schema: {
          body: PatchPreferencesBodyDto,
          response: {
            "200": PreferencesResponseDto,
            "400": ErrorEnvelopeDto,
            "401": UnauthorizedEnvelopeDto,
          },
        },
      },
      async (request, reply) => {
        const actorId = await requireActor(request, reply);
        if (actorId === null) return;
        const body = (request.body ?? {}) as Partial<AccountPreferences>;
        if (!physicalDiceEnabled && (body.show_3d_dice !== undefined || body.dice_color !== undefined)) {
          return reply.code(400).send({error:{code:"bad_request",message:"Physical dice are disabled."},requestId:request.id});
        }
        const patch = {
          ...(body.theme_default !== undefined && {theme_default:body.theme_default}),
          ...(body.dice_color !== undefined && {dice_color:body.dice_color}),
          ...(body.show_3d_dice !== undefined && {show_3d_dice:body.show_3d_dice}),
        };
        const result = Object.keys(patch).length
          ? await identity.patchPreferences(actorId, patch)
          : await identity.getPreferences(actorId);
        if (!result.ok) {
          return reply.code(500).send({
            error: { code: result.error.code, message: result.error.message },
            requestId: request.id,
          });
        }
        return physicalDiceEnabled ? result.value : { theme_default: result.value.theme_default };
      },
    );
  });
