import type { Static, TObject, TProperties, TSchema, TUnion } from "@sinclair/typebox";

// One route of the API: what it takes, what it answers and who may call it.
// The server validates requests with these schemas, tests check responses
// against them, and the OpenAPI document is generated from them.

/** Token scopes. A browser session holds all of them. */
export const SCOPES = [
  "characters:read",
  "characters:write",
  "systems:read",
  "systems:write",
  "campaigns:read",
  "campaigns:write",
] as const;

export type Scope = (typeof SCOPES)[number];

/**
 * Who may call a route: a token scope, or several that are all needed;
 * `session` for account management that needs a browser session, `signed_in`
 * for any principal, `display` for a paired display with the secret of its own
 * credential, or `anyone`.
 */
export type RouteAccess = Scope | readonly Scope[] | "session" | "signed_in" | "display" | "anyone";

/** The header in which a paired display sends its secret. */
export const DISPLAY_SECRET_HEADER = "x-display-secret";

export type RateBucket = "validate" | "publish" | "upload";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * `binary` answers an image, and `events` a stream of server-sent events with
 * the data that each kind of event carries; a status without any of them
 * answers no body.
 */
export type Success = {
  readonly status: 200 | 201 | 204;
  readonly schema?: TSchema;
  readonly binary?: true;
  readonly events?: Readonly<Record<string, TSchema>>;
};

export type RouteContract = {
  readonly id: string;
  readonly method: Method;
  /** Under `/api/v1`, with `{name}` for parameters. */
  readonly path: string;
  readonly description: string;
  readonly access: RouteAccess;
  readonly params?: TObject;
  readonly query?: TObject;
  readonly body?: TObject | TUnion<TObject[]>;
  readonly example?: unknown;
  readonly success: Success;
  readonly bodyLimit?: number;
  readonly bucket?: RateBucket;
};

type Infer<Schema> = Schema extends TSchema ? Static<Schema> : undefined;

export type RouteInput<Contract extends RouteContract> = {
  params: Infer<Contract["params"]>;
  query: Infer<Contract["query"]>;
  body: Infer<Contract["body"]>;
};

export type RouteOutput<Contract extends RouteContract> = Contract["success"]["schema"] extends TSchema
  ? Static<Contract["success"]["schema"]>
  : undefined;

/** Keeps the literal types, so a handler's input and output are inferred. */
export const route = <const Contract extends RouteContract>(contract: Contract): Contract => contract;

/**
 * The published shape of a value that is validated later than the request.
 * A system document is only checked to be an object here: assessing it gives
 * ordered diagnostics with document paths, which a refused request cannot.
 */
const published = new WeakMap<object, TSchema>();

export function publishedAs<Schema extends TSchema>(schema: Schema, shape: TSchema): Schema {
  published.set(schema, shape);
  return schema;
}

export const publishedShape = (schema: object): TSchema | undefined => published.get(schema);

export type { TProperties };
