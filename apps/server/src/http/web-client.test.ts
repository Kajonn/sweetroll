import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLogger } from "../platform/logging.ts";
import { buildApp } from "./app.ts";
import { contentPolicy, loadWebClient } from "./web-client.ts";

const PAGE = '<!doctype html><script>document.title = "x";</script><script src="/assets/a-1.js"></script>';
const SCRIPT = "export const words = 'sweet roll '.repeat(9);";

let directory: string;
let app: FastifyInstance;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "sweetroll-web-"));
  await mkdir(join(directory, "assets"));
  await mkdir(join(directory, ".vite"));
  await writeFile(join(directory, "index.html"), PAGE);
  await writeFile(join(directory, "assets/a-1.js"), SCRIPT);
  await writeFile(join(directory, "assets/a-1.js.gz"), gzipSync(SCRIPT));
  await writeFile(join(directory, "assets/a-1.js.map"), "{}");
  await writeFile(join(directory, ".vite/manifest.json"), "{}");
  app = await buildApp({
    logger: createLogger("silent"),
    database: { query: async () => ({ rows: [] }) },
    webClient: await loadWebClient(directory),
    httpsOnly: true,
    registerApi: (api) => {
      api.get("/thing", async () => ({ ok: true }));
    },
  });
});

afterAll(async () => {
  await app.close();
  await rm(directory, { recursive: true });
});

const get = (url: string, headers: Record<string, string> = {}) => app.inject({ url, headers });

it("answers the page for every screen, always asked for anew", async () => {
  for (const url of ["/", "/characters/1?view=manage", "/index.html"]) {
    const response = await get(url, { accept: "text/html,*/*;q=0.8" });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe(PAGE);
    expect(response.headers).toMatchObject({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache",
      "strict-transport-security": "max-age=31536000",
      "x-content-type-options": "nosniff",
    });
    expect(response.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    const again = await get(url, { "if-none-match": String(response.headers.etag) });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe("");
  }
});

it("does not answer a page where metrics would be", async () => {
  expect((await get("/metrics")).statusCode).toBe(404);
});

it("allows the inline script by its hash and nothing else inline", () => {
  const policy = contentPolicy(PAGE);
  expect(policy).toContain("script-src 'self' 'sha256-SMvsNDpfnjuHfEuQmiwN5xVKOubsOJP6wvxn2UhM8x8='");
  expect(policy).not.toContain("unsafe");
});

it("lets a script that runs as a worker load the app's files and the physics of the dice", async () => {
  const { headers } = await get("/assets/a-1.js");
  expect(headers["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'",
  );
});

it("answers files compressed as the browser asks, to be kept for good", async () => {
  const response = await get("/assets/a-1.js", { "accept-encoding": "gzip, deflate, br" });
  expect(response.headers).toMatchObject({
    "content-encoding": "gzip",
    "cache-control": "public, max-age=31536000, immutable",
    vary: "accept-encoding",
  });
  expect(gunzipSync(response.rawPayload).toString()).toBe(SCRIPT);
  const plain = await get("/assets/a-1.js", { "accept-encoding": "gzip;q=0" });
  expect(plain.headers["content-encoding"]).toBeUndefined();
  expect(plain.body).toBe(SCRIPT);
});

it("does not answer a page for what is missing or belongs to the API", async () => {
  for (const url of [
    "/assets/gone.js",
    "/assets/a-1.js.map",
    "/.vite/manifest.json",
    "/api/v1/none",
    "/api",
  ]) {
    const response = await get(url);
    expect(response.statusCode, url).toBe(404);
    expect(response.json().error.code).toBe("not_found");
  }
  expect((await get("/characters", { accept: "application/json" })).statusCode).toBe(404);
  const answer = await get("/api/thing");
  expect(answer.json()).toEqual({ ok: true });
  expect(answer.headers["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
});

it("refuses to start without a page", async () => {
  await expect(loadWebClient(join(directory, "assets"))).rejects.toThrow("no index.html");
});
