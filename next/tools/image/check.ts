/**
 * Starts the container image as a deployment does, and checks what only shows there:
 *
 *   DATABASE_URL=postgres://… SWEETROLL_CLAMD_HOST=127.0.0.1 node tools/image/check.ts sweetroll-next
 *
 * The settings are those of an acceptance site: production, with test sign-in
 * and API tokens. The database has to be empty, and its user may make another
 * one: a backup is restored into that. The container uses the network of this
 * machine and listens on PORT, or 3000. With `--keep` it is left running, for
 * the browser tests.
 */
import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";

import pg from "pg";
import sharp from "sharp";
import { read } from "../parity/accounts.ts";

const run = promisify(execFile);
const [image = ""] = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
if (image === "") throw new Error("Name the image to check.");
const { DATABASE_URL = "", SWEETROLL_CLAMD_HOST = "", PORT = "3000" } = process.env;
if (DATABASE_URL === "" || SWEETROLL_CLAMD_HOST === "")
  throw new Error("DATABASE_URL and SWEETROLL_CLAMD_HOST are required.");

const NAME = "sweetroll-image-check";
const base = `http://localhost:${PORT}`;
const docker = async (...command: string[]) => {
  const { stdout, stderr } = await run("docker", command);
  return `${stdout}${stderr}`.trim();
};

const told = new Set<string>();
function expect(isSo: boolean, what: string): void {
  if (!isSo) throw new Error(`Not so: ${what}`);
  if (!told.has(what)) console.log(`ok  ${what}`);
  told.add(what);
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

/** The API token of a new person, with every right. */
async function token(): Promise<string> {
  const call = await person();
  const scopes = ["systems", "characters", "campaigns"].flatMap((area) => [`${area}:read`, `${area}:write`]);
  const answer = await call("POST", "/personal-tokens", { label: "Image check", scopes, expiresInDays: 1 });
  return String(read(await answer.json(), "token"));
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

const settings = (values: Record<string, string>) => [
  ...["--network", "host"],
  ...Object.entries(values).flatMap(([name, value]) => ["-e", `${name}=${value}`]),
];
const secret = randomBytes(32).toString("hex");

/** Starts the server as this container, with its pictures in a volume of the same name. */
async function start(name: string, database: string): Promise<void> {
  await docker(
    ...["run", "--detach", "--name", name, "--volume", `${name}:/app/data/media`],
    ...settings({
      DATABASE_URL: database,
      PORT,
      AUTHORITATIVE_ROLL_SECRET: secret,
      SWEETROLL_CLAMD_HOST,
      SWEETROLL_TEST_AUTH: "true",
      SWEETROLL_PHYSICAL_DICE: "true",
      SWEETROLL_PERSONAL_TOKENS: "true",
      TRUSTED_PROXY_CIDRS: "127.0.0.1,::1",
    }),
    image,
  );
  await ready();
}
const remove = (name: string) =>
  docker("rm", "--force", "--volumes", name).then(() => docker("volume", "rm", name));

const initialize = ["node", "apps/server/src/db-init.ts"];
await docker("run", "--rm", ...settings({ DATABASE_URL }), image, ...initialize);
await start(NAME, DATABASE_URL);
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

const python = async (program: string, tokens: NodeJS.ProcessEnv) => {
  const path = resolve(import.meta.dirname, "../../docs/api", program);
  await run("python3", [path, "--base-url", base], { env: { ...process.env, ...tokens } });
};
await python("character.py", { SWEETROLL_API_TOKEN: await token() });
await python("campaign.py", { SWEETROLL_GM_TOKEN: await token(), SWEETROLL_PLAYER_TOKEN: await token() });
expect(true, "the programs of the API guide run");

const picture = await portrait();
const before = await picture();
await docker("restart", "--time", "20", NAME);
await ready();
expect(before.length > 0 && (await picture()) === before, "a picture is still there after a restart");

// The tools of PostgreSQL have to be of the server's version, so they come from its image.
const COPY = `${NAME}-copy`;
const client = new pg.Client({ connectionString: DATABASE_URL });
await client.connect();
const { rows } = await client.query<{ major: number }>(
  "SELECT current_setting('server_version_num')::int / 10000 AS major",
);
const copied = new URL(DATABASE_URL);
copied.pathname += "_copy";
await client.query(`CREATE DATABASE ${pg.escapeIdentifier(copied.pathname.slice(1))}`);
const operate = (script: string, volume: string, database: string) =>
  docker(
    ...["run", "--rm", "--volume", `${resolve(import.meta.dirname, "../../ops")}:/ops:ro`],
    ...["--volume", `${volume}:/pictures`, "--volume", `${NAME}-backups:/backups`],
    ...settings({ DATABASE_URL: database, SWEETROLL_MEDIA_DIR: "/pictures" }),
    ...[`postgres:${rows[0]?.major}-alpine`, "sh", `/ops/${script}.sh`, "/backups/one"],
  );
await operate("backup", NAME, DATABASE_URL);
await operate("restore", COPY, copied.href);
const again = await operate("restore", COPY, copied.href).catch((failure: Error) => failure);
expect(again instanceof Error, "a backup is not restored over what is there");

await docker("stop", "--time", "20", NAME);
const exit = await docker("inspect", "--format", "{{.State.ExitCode}}", NAME);
expect(exit === "0", "it stops by itself when it is asked to");

await start(COPY, copied.href);
expect((await picture()) === before, "a server on a restored backup knows the person and has the picture");
await remove(COPY);
await docker("volume", "rm", `${NAME}-backups`);
await client.query(`DROP DATABASE ${pg.escapeIdentifier(copied.pathname.slice(1))}`);
await client.end();

if (process.argv.includes("--keep")) {
  await docker("start", NAME);
  await ready();
} else await remove(NAME);
