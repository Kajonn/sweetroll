import { type Static, Type } from "@sinclair/typebox";

import { DateTime, IdempotencyKey, literals, nullable, object, Text, Uuid } from "./common.ts";
import { route, SCOPES } from "./route.ts";

export const Theme = literals("light", "dark", "system");

export const Preferences = object({
  theme: Type.Union([Theme, Type.Null()], { description: "null follows the active system's theme." }),
  show3dDice: Type.Boolean(),
  diceColor: Type.String({ pattern: "^#[0-9A-Fa-f]{6}$" }),
});
export type Preferences = Static<typeof Preferences>;

export const PreferencesPatch = Type.Partial(Preferences, { additionalProperties: false });
export type PreferencesPatch = Static<typeof PreferencesPatch>;

const Scope = literals(...SCOPES);

export const Session = Type.Union([
  object({ state: literals("anonymous", "session_expired") }),
  object({
    state: Type.Literal("authenticated"),
    via: literals("session", "token"),
    scopes: Type.Array(Scope),
    user: object({ id: Uuid, displayName: nullable(Text), locale: Text }),
    preferences: Preferences,
    simulatedDice: Type.Boolean({ description: "Whether this server prepares throws of simulated dice." }),
  }),
]);

export type Session = Static<typeof Session>;

const tokenProperties = {
  id: Uuid,
  label: Text,
  scopes: Type.Array(Scope),
  createdAt: DateTime,
  expiresAt: DateTime,
};
export const PersonalToken = object(tokenProperties);
export const PersonalTokens = object({ enabled: Type.Boolean(), tokens: Type.Array(PersonalToken) });
export const IssuedToken = object({
  ...tokenProperties,
  token: Type.String({ description: "Shown only once." }),
});

export const SignedIn = object({ userId: Uuid, sessionId: Uuid, expiresAt: DateTime });

export const identityRoutes = {
  readSession: route({
    id: "readSession",
    method: "GET",
    path: "/session",
    description: "The signed-in person and their preferences, or why there is none.",
    access: "anyone",
    success: { status: 200, schema: Session },
  }),
  signOut: route({
    id: "signOut",
    method: "DELETE",
    path: "/session",
    description: "End the browser session.",
    access: "anyone",
    success: { status: 204 },
  }),
  updatePreferences: route({
    id: "updatePreferences",
    method: "PATCH",
    path: "/session/preferences",
    description: "Change the named preferences and keep the others.",
    access: "session",
    body: Type.Composite([object({ idempotencyKey: IdempotencyKey }), PreferencesPatch], {
      additionalProperties: false,
    }),
    success: { status: 200, schema: Preferences },
  }),
  listTokens: route({
    id: "listTokens",
    method: "GET",
    path: "/personal-tokens",
    description: "List the active API tokens, without their secrets.",
    access: "session",
    success: { status: 200, schema: PersonalTokens },
  }),
  issueToken: route({
    id: "issueToken",
    method: "POST",
    path: "/personal-tokens",
    description: "Issue an API token. Its secret is in this response only.",
    access: "session",
    body: object({
      label: Type.String({ minLength: 1, maxLength: 80, pattern: "\\S" }),
      scopes: Type.Array(Scope, { minItems: 1, maxItems: SCOPES.length, uniqueItems: true }),
      expiresInDays: Type.Integer({ minimum: 1, maximum: 90 }),
    }),
    success: { status: 201, schema: IssuedToken },
    bodyLimit: 4096,
  }),
  revokeToken: route({
    id: "revokeToken",
    method: "DELETE",
    path: "/personal-tokens/{tokenId}",
    description: "Revoke an API token.",
    access: "session",
    params: object({ tokenId: Uuid }),
    success: { status: 204 },
  }),
} as const;

/** Served under `/api/dev`, and only where development sign-in is on. Not part of the published API. */
export const developmentRoutes = {
  signIn: route({
    id: "developmentSignIn",
    method: "POST",
    path: "/signin",
    description: "Sign in with a test code.",
    access: "anyone",
    body: object({
      code: Type.String({ minLength: 1, maxLength: 2048 }),
      redirectUri: Type.String({ minLength: 1, maxLength: 2048 }),
    }),
    success: { status: 200, schema: SignedIn },
  }),
  listSignInCodes: route({
    id: "listDevelopmentSignInCodes",
    method: "GET",
    path: "/signin/codes",
    description: "Suggested test codes.",
    access: "anyone",
    success: { status: 200, schema: object({ codes: Type.Array(Text) }) },
  }),
} as const;
