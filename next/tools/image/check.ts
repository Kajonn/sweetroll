/**
 * Starts the container image as a deployment does, and checks what only shows there:
 *
 *   DATABASE_URL=postgres://… SWEETROLL_CLAMD_HOST=127.0.0.1 node tools/image/check.ts sweetroll-next
 *
 * The settings are those of an acceptance site: production, with test sign-in
 * and API tokens. The database has to be empty. The container uses the network of this machine
 * and listens on PORT, or 3000. With `--keep` it is left running, for the browser tests.
 */
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { promisify } from "node:util";

import sharp from "sharp";
import { read } from "../parity/accounts.ts";

const run = promisify(execFile);
const [image] = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
if (image === undefined) throw new Error("Name the image to check.");
const { DATABASE_URL = "", SWEETROLL_CLAMD_HOST = "", PORT = "3000" } = process.env;
if (DATABASE_URL === "" || SWEETROLL_CLAMD_HOST === "")
  throw new Error("DATABASE_URL and SWEETROLL_CLAMD_HOST are required.");

const NAME = "sweetroll-image-check";
const base = `http://localhost:${PORT}`;
const docker = async (...command: string[]) => {
  const { stdout, stderr } = await run("docker", command);
  return `${stdout}${stderr}`.trim();
};

function expect(isSo: boolean, what: string): void {
  if (!isSo) throw new Error(`Not so: ${what}`);
  console.log(`ok  ${what}`);
}

/** Waits until the server answers that it is ready. */
async function ready(): Promise<void> {
  for (let tries = 0; tries < 60; tries += 1) {
    const answer = await fetch(`${base}/health/ready`).catch(() => undefined);
    if (answer?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The server is not ready.\n${await docker("logs", "--tail", "30", NAME)}`);
}

/** Signs in and returns what calls the API as this person. */
async function person() {
  // The server expects HTTPS in front of it, so that is where its own pages come from.
  const headers = { "content-type": "application/json", origin: base.replace("http:", "https:") };
  const credentials = { code: `code-image-${randomBytes(4).toString("hex")}`, redirectUri: `${base}/cb` };
  const signIn = await fetch(`${base}/api/dev/signin`, {
    method: "POST",
    headers,
    body: JSON.stringify(credentials),
  });
  const cookie = signIn.headers.getSetCookie()[0] ?? "";
  expect(/^__Host-.*; Secure/i.test(cookie), "the session cookie is only for HTTPS and this host");
  return async (method: string, path: string, payload?: object): Promise<Response> => {
    const answer = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: { ...headers, cookie: cookie.split(";")[0] ?? "" },
      ...(payload && { body: JSON.stringify(payload) }),
    });
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${await answer.text()}`);
    return answer;
  };
}

/** Makes a character with a portrait and returns how to read the picture. */
async function portrait(): Promise<() => Promise<string>> {
  const call = await person();
  const command = () => ({ idempotencyKey: randomUUID() });
  const { templates } = (await (await call("GET", "/templates")).json()) as {
    templates: { versionId: string }[];
  };
  const source = { kind: "clone", versionId: templates[0]?.versionId };
  const made = await (await call("POST", "/systems", { source, ...command() })).json();
  const system = `/systems/${read(made, "system", "systemId")}`;
  const publication = { semanticVersion: "1.0.0", expectedRevision: read(made, "draft", "revision") };
  const version = await (await call("POST", `${system}/publish`, { ...publication, ...command() })).json();
  const sheet = {
    systemVersionId: read(version, "versionId"),
    entityDefinitionId: "character",
    name: "Aria",
  };
  const character = await (await call("POST", "/characters", { ...sheet, ...command() })).json();
  const path = `/characters/${read(character, "characterId")}`;
  const picture = await sharp({ create: { width: 48, height: 32, channels: 3, background: "#7a1f3d" } })
    .png()
    .toBuffer();
  await call("PUT", `${path}/portrait`, {
    dataBase64: picture.toString("base64"),
    contentType: "image/png",
    description: "Aria at dusk",
    expectedCharacterRevision: read(character, "revision"),
    expectedPortraitRevision: 0,
    ...command(),
  });
  return async () =>
    Buffer.from(await (await call("GET", `${path}/portrait/thumbnail`)).arrayBuffer()).toString("base64");
}

const bare = await run("docker", ["run", "--rm", image]).catch((failure) => failure);
expect(bare.code === 1 && /is required/.test(bare.stderr), "without its settings it stops and names one");

const network = ["--network", "host", "-e", `DATABASE_URL=${DATABASE_URL}`];
await docker("run", "--rm", ...network, image, "node", "apps/server/src/db-init.ts");
await docker(
  ...["run", "--detach", "--name", NAME, "--volume", `${NAME}:/app/data/media`, ...network],
  ...["-e", `PORT=${PORT}`, "-e", `AUTHORITATIVE_ROLL_SECRET=${randomBytes(32).toString("hex")}`],
  ...["-e", `SWEETROLL_CLAMD_HOST=${SWEETROLL_CLAMD_HOST}`, "-e", "SWEETROLL_TEST_AUTH=true"],
  ...[
    "-e",
    "SWEETROLL_PHYSICAL_DICE=true",
    "-e",
    "SWEETROLL_PERSONAL_TOKENS=true",
    "-e",
    "TRUSTED_PROXY_CIDRS=127.0.0.1,::1",
  ],
  image,
);
await ready();
const processes = await docker("top", NAME, "-eo", "pid,uid,args");
const owners = processes
  .split("\n")
  .slice(1)
  .map((line) => line.trim().split(/\s+/)[1]);
expect(owners.length > 0 && !owners.includes("0"), "nothing in it runs as root");

const page = await fetch(`${base}/characters`);
const html = await page.text();
expect(page.ok && html.includes('<div id="root">'), "it serves the web client at any address");
const [script = ""] = /\/assets\/index-[^"]+\.js/.exec(html) ?? [];
const asset = await fetch(`${base}${script}`);
expect(asset.ok && asset.headers.get("content-encoding") !== null, "the client's files come compressed");
expect((await fetch(`${base}${script}.map`)).status === 404, "there are no source maps");

const picture = await portrait();
const before = await picture();
await docker("restart", "--time", "20", NAME);
await ready();
expect(before.length > 0 && (await picture()) === before, "a picture is still there after a restart");

await docker("stop", "--time", "20", NAME);
const exit = await docker("inspect", "--format", "{{.State.ExitCode}}", NAME);
expect(exit === "0", "it stops by itself when it is asked to");

if (process.argv.includes("--keep")) {
  await docker("start", NAME);
  await ready();
} else await docker("rm", "--volumes", NAME).then(() => docker("volume", "rm", NAME));
