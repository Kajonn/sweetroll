import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

// The built web client. It is a few hundred kilobytes, so it is read once
// when the server starts and answered from memory. The build has compressed
// each file already.

type Encoding = "br" | "gzip" | "identity";
type Served = {
  type: string;
  etag: string;
  /** Its name changes with its content, so a browser keeps it for good. */
  immutable: boolean;
  /** What a page may load, or a worker. */
  policy: string | undefined;
  bodies: Partial<Record<Encoding, Buffer>> & { identity: Buffer };
};
export type WebClient = { files: ReadonlyMap<string, Served>; page: Served };

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
};
const COMPRESSED: Readonly<Record<string, Encoding>> = { ".br": "br", ".gz": "gzip" };
const PAGE = "/index.html";

export async function loadWebClient(directory: string): Promise<WebClient> {
  const files = new Map<string, Served>();
  const names = await readdir(directory, { recursive: true });
  await Promise.all(
    names.map(async (name) => {
      const type = TYPES[extname(name)];
      // The build's own notes are in a folder whose name starts with a dot.
      if (type === undefined || name.startsWith(".")) return;
      const identity = await readFile(join(directory, name));
      const bodies: Served["bodies"] = { identity };
      for (const [ending, encoding] of Object.entries(COMPRESSED)) {
        if (names.includes(name + ending)) bodies[encoding] = await readFile(join(directory, name + ending));
      }
      files.set(`/${name.split(sep).join("/")}`, {
        type,
        etag: `"${createHash("sha256").update(identity).digest("base64url").slice(0, 22)}"`,
        immutable: name.startsWith(`assets${sep}`),
        policy: policyOf(extname(name), identity),
        bodies,
      });
    }),
  );
  const page = files.get(PAGE);
  if (page === undefined) throw new Error(`${directory} has no index.html; build the web client first`);
  return { files, page };
}

function policyOf(ending: string, content: Buffer): string | undefined {
  if (ending === ".html") return contentPolicy(content.toString("utf8"));
  // Counts only for a script that runs as a worker. It fetches files of the app, and the
  // physics of the dice among them is a program of its own kind.
  return ending === ".js"
    ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'"
    : undefined;
}

/** Everything comes from this server. The one inline script is allowed by its hash. */
export function contentPolicy(html: string): string {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, script = ""]) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
  );
  return [
    "default-src 'none'",
    ["script-src 'self'", ...inline].join(" "),
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Every address that is not a file is a screen of the app, which finds out by itself what to show. */
export function serveWebClient(app: FastifyInstance, client: WebClient): void {
  app.get("/*", async (request, reply) => {
    const path = pathOf(request);
    const file = client.files.get(path);
    if (file !== undefined) return send(request, reply, file);
    if (!isScreen(request, path)) return reply.callNotFound();
    return send(request, reply, client.page);
  });
}

const pathOf = (request: FastifyRequest) => request.url.split("?", 1)[0] ?? "/";

function isScreen(request: FastifyRequest, path: string): boolean {
  if (path === "/api" || path.startsWith("/api/")) return false;
  // A script or picture that is gone must not be answered with a page.
  return extname(path) === "" && (request.headers.accept ?? "*/*").match(/text\/html|\*\/\*/) !== null;
}

function send(request: FastifyRequest, reply: FastifyReply, file: Served) {
  reply.header("cache-control", file.immutable ? "public, max-age=31536000, immutable" : "no-cache");
  reply.header("etag", file.etag);
  reply.header("vary", "accept-encoding");
  if (file.policy !== undefined) reply.header("content-security-policy", file.policy);
  if (request.headers["if-none-match"]?.includes(file.etag)) return reply.code(304).send();
  const encoding = chooseEncoding(request.headers["accept-encoding"], file);
  if (encoding !== "identity") reply.header("content-encoding", encoding);
  return reply.type(file.type).send(file.bodies[encoding]);
}

function chooseEncoding(accepted: string | string[] | undefined, file: Served): Encoding {
  const offers = String(accepted ?? "")
    .split(",")
    .map((offer) => offer.trim().split(/\s*;\s*q=/))
    .filter(([, weight]) => Number(weight ?? 1) > 0)
    .map(([name]) => name);
  return (
    (["br", "gzip"] as const).find((encoding) => file.bodies[encoding] && offers.includes(encoding)) ??
    "identity"
  );
}
