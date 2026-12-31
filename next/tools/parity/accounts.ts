/** People with an API token on a running app: the current one or the rewrite. */
import { randomBytes } from "node:crypto";

export type Target = "old" | "next";
export type Server = { readonly target: Target; readonly base: string };

const PATHS = {
  old: { signIn: "/dev/signin", tokens: "/me/personal-tokens" },
  next: { signIn: "/api/dev/signin", tokens: "/api/v1/personal-tokens" },
} as const;

export type Reply = { status: number; body: unknown };
export type Call = (method: string, path: string, payload?: object) => Promise<Reply>;

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What the keys lead to in a reply's body, or undefined. */
export function read(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>((inner, key) => (isObject(inner) ? inner[key] : undefined), value);
}

/** Reads `old=<url>` or `next=<url>`. */
export function parseServer(argument: string | undefined): Server {
  const [, target, base] = argument?.match(/^(old|next)=(https?:\/\/.+?)\/?$/) ?? [];
  if (target === undefined || base === undefined) {
    throw new Error("Name each server as old=<base URL> or next=<base URL>.");
  }
  return { target: target as Target, base };
}

/** Someone with a token: what they call the API with. */
export type Person = { readonly call: Call; readonly headers: Readonly<Record<string, string>> };

/** An address that no other client has, for the header that the server believes from a proxy. */
export const ownAddress = () => ({ "x-forwarded-for": `10.${[...randomBytes(3)].join(".")}` });

export const openAccount = async (server: Server, scopes: readonly string[]): Promise<Call> =>
  (await openPerson(server, scopes)).call;

/**
 * Signs in a new person and gives them a token. Calls go to `/api/v1`. Each
 * person has an address of their own, which the server believes when
 * `TRUSTED_PROXY_CIDRS` lists this machine.
 */
export async function openPerson({ target, base }: Server, scopes: readonly string[]): Promise<Person> {
  const paths = PATHS[target];
  const origin = new URL(base).origin;
  const client = ownAddress();
  const send = async (method: string, path: string, headers: Record<string, string>, payload?: object) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...client,
        ...headers,
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    return { response, status: response.status, body: (await response.json()) as unknown };
  };
  const credentials = {
    code: `code-parity-${randomBytes(4).toString("hex")}`,
    redirectUri: `${origin}/cb`,
  };
  const signIn = await send("POST", paths.signIn, {}, credentials);
  const cookie = signIn.response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const wanted = { label: "Parity", scopes, expiresInDays: 1 };
  const issued = await send("POST", paths.tokens, { cookie, origin }, wanted);
  const token = read(issued.body, "token");
  if (typeof token !== "string") throw new Error(`${base} gave no token (${issued.status})`);
  const bearer = { authorization: `Bearer ${token}` };
  return {
    headers: { ...client, ...bearer },
    async call(method, path, payload) {
      const { status, body } = await send(method, `/api/v1${path}`, bearer, payload);
      if (status === 429 || status >= 500) {
        throw new Error(`${base} answered ${status} to ${method} ${path}`);
      }
      return { status, body };
    },
  };
}
