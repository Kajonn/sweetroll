import type { ApiRoute, developmentRoutes, RouteInput, RouteOutput } from "@sweetroll/contracts";

// Every request to the server goes through here. What a route takes and
// answers comes from its contract, as types only.

type DevelopmentRoute = (typeof developmentRoutes)[keyof typeof developmentRoutes];
type Routes = {
  [Route in ApiRoute as `${Route["method"]} ${Route["path"]}`]: Route;
} & {
  [Route in DevelopmentRoute as `${Route["method"]} /dev${Route["path"]}`]: Route;
};
export type RouteKey = keyof Routes & string;

type Part<Input, Name extends keyof Input> = [Input[Name]] extends [undefined]
  ? unknown
  : Record<never, never> extends Input[Name]
    ? { readonly [Key in Name]?: Input[Name] }
    : { readonly [Key in Name]: Input[Name] };
type Parts<Input extends { params: unknown; query: unknown; body: unknown }> = Part<Input, "params"> &
  Part<Input, "query"> &
  Part<Input, "body">;
export type CallInput<Key extends RouteKey> = Parts<RouteInput<Routes[Key]>>;
export type CallOutput<Key extends RouteKey> = RouteOutput<Routes[Key]>;

export type CallOptions = {
  signal?: AbortSignal | undefined;
  /** How long to wait for the whole answer. An upload needs more. */
  timeoutMs?: number;
};
type Arguments<Key extends RouteKey> =
  Record<never, never> extends CallInput<Key>
    ? [input?: CallInput<Key>, options?: CallOptions]
    : [input: CallInput<Key>, options?: CallOptions];

export type Call = <Key extends RouteKey>(route: Key, ...rest: Arguments<Key>) => Promise<CallOutput<Key>>;

/** A request that was refused, or that got no usable answer. */
export class ApiError extends Error {
  override name = "ApiError";
  /** The server's code, or `unreachable` when nothing usable came back. */
  readonly code: string;
  /** 0 when there was no answer. */
  readonly status: number;
  readonly requestId: string | undefined;
  readonly details: unknown;
  readonly retryAfterMs: number | undefined;

  constructor(
    code: string,
    message: string,
    status: number,
    rest: { requestId?: string; details?: unknown; retryAfterMs?: number | undefined } = {},
  ) {
    super(message);
    this.code = code;
    this.status = status;
    this.requestId = rest.requestId;
    this.details = rest.details;
    this.retryAfterMs = rest.retryAfterMs;
  }

  /** The same request may succeed later. The server may or may not have done it already. */
  get passing(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

const TIMEOUT_MS = 20_000;

export function createCall({
  fetch,
  onUnauthenticated = () => {},
}: {
  fetch: typeof globalThis.fetch;
  /** Told of every answer that says the sign-in is over. */
  onUnauthenticated?: () => void;
}): Call {
  return async (route, ...rest) => {
    const [input = {}, options = {}] = rest as [
      { params?: Record<string, string>; query?: Record<string, unknown>; body?: unknown }?,
      CallOptions?,
    ];
    const [method = "", path = ""] = route.split(" ");
    const timeout = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

    let response: Response;
    let text: string;
    try {
      response = await fetch(address(path, input.params, input.query), {
        method,
        signal,
        credentials: "same-origin",
        ...(input.body === undefined
          ? {}
          : { body: JSON.stringify(input.body), headers: { "content-type": "application/json" } }),
      });
      text = await response.text();
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new ApiError("unreachable", "The server did not answer.", 0);
    }
    if (response.status === 401) onUnauthenticated();
    const answer = parse(text);
    if (!response.ok) throw refusal(response, answer);
    if (response.status === 204) return undefined as never;
    // A proxy or a hotel's sign-in page can answer in place of the server.
    if (answer === undefined) throw new ApiError("unreachable", "The answer was not from the server.", 0);
    return answer as never;
  };
}

/** The address of a route, also for what the browser loads by itself, such as pictures and streams. */
export function address(
  path: string,
  params: Readonly<Record<string, string>> = {},
  query: Readonly<Record<string, unknown>> = {},
): string {
  const filled = path.replaceAll(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`"${path}" needs ${name}.`);
    return encodeURIComponent(value);
  });
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) search.set(name, String(value));
  }
  const root = path.startsWith("/dev/") ? "/api" : "/api/v1";
  return `${root}${filled}${search.size > 0 ? `?${search}` : ""}`;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function refusal(response: Response, answer: unknown): ApiError {
  const { error, requestId } = (answer ?? {}) as {
    error?: { code?: string; message?: string; details?: unknown };
    requestId?: string;
  };
  const wait = Number(response.headers.get("retry-after") ?? Number.NaN);
  return new ApiError(
    error?.code ?? (response.status >= 500 ? "temporarily_unavailable" : "internal"),
    error?.message ?? `The server answered ${response.status}.`,
    response.status,
    {
      ...(requestId === undefined ? {} : { requestId }),
      details: error?.details,
      retryAfterMs: Number.isFinite(wait) ? wait * 1000 : undefined,
    },
  );
}
