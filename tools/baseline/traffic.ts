import { gzipSync } from "node:zlib";

export type StartedRequest = { url: string; method: string; startedAt: number };

/** One finished request, as the browser reported it. */
export type RecordedRequest = StartedRequest & {
  resourceType: string;
  /** Bytes on the wire: headers and the encoded body. */
  transferBytes: number;
  /** The decoded body, when it is a script; used to size it gzip-compressed. */
  scriptBody?: Buffer;
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** A request path with its identifiers replaced, so repeated calls group together. */
export function requestKey(request: Pick<RecordedRequest, "url" | "method">): string {
  const { pathname } = new URL(request.url);
  return `${request.method} ${pathname.replace(UUID, ":id")}`;
}

/** Whether a request goes to the app's server: same origin, under one of its server paths. */
export function isApiCall(
  request: Pick<RecordedRequest, "url">,
  origin: string,
  serverPaths: readonly string[],
): boolean {
  const url = new URL(request.url);
  return url.origin === origin && serverPaths.some((prefix) => url.pathname.startsWith(prefix));
}

/** How many times each request key occurs, the most frequent first. */
export function countByKey(
  requests: readonly Pick<RecordedRequest, "url" | "method">[],
): Record<string, number> {
  const counts = new Map<string, number>();
  for (const request of requests) counts.set(requestKey(request), (counts.get(requestKey(request)) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b)));
}

export type ScriptSize = { url: string; transferBytes: number; gzipBytes: number };

/**
 * The scripts a screen loaded, sized both as transferred and gzip-compressed.
 * The gzip size does not depend on whether the server compresses; a script
 * whose body the browser does not give out counts with its transferred size.
 */
export function scriptSizes(requests: readonly RecordedRequest[]): ScriptSize[] {
  return requests
    .filter((request) => request.resourceType === "script")
    .map((request) => ({
      url: new URL(request.url).pathname,
      transferBytes: request.transferBytes,
      gzipBytes:
        request.scriptBody === undefined
          ? request.transferBytes
          : gzipSync(request.scriptBody, { level: 9 }).length,
    }))
    .sort((a, b) => b.gzipBytes - a.gzipBytes || a.url.localeCompare(b.url));
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("No samples");
  const sorted = values.toSorted((a, b) => a - b);
  const upper = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const lower = sorted[Math.ceil(sorted.length / 2) - 1] ?? 0;
  return (lower + upper) / 2;
}

/** Requests that started in the half-open window [from, to). */
export function startedBetween<T extends Pick<RecordedRequest, "startedAt">>(
  requests: readonly T[],
  from: number,
  to = Number.POSITIVE_INFINITY,
): T[] {
  return requests.filter((request) => request.startedAt >= from && request.startedAt < to);
}
