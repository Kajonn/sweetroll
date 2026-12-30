/**
 * Publishes every system fixture on two servers and reports what differs:
 *
 *   node tools/parity/publish.ts old=http://127.0.0.1:4810 next=http://127.0.0.1:4820
 *
 * The first server is the reference: a fixture that does not do there what it
 * should (publish, or fail) counts as a difference too, so two servers cannot
 * agree by failing alike. Identifiers and timestamps are ignored. Checksums
 * cover identifiers, so each is checked against its own package instead.
 */
import { randomBytes, randomUUID } from "node:crypto";

import { calculatePackageChecksum } from "../../packages/rules/src/package/canonical.ts";
import { type PublishCase, publishCases } from "./publish-cases.ts";

export type Target = "old" | "next";

const PATHS = {
  old: { signIn: "/dev/signin", tokens: "/me/personal-tokens" },
  next: { signIn: "/api/dev/signin", tokens: "/api/v1/personal-tokens" },
} as const;

/** An account may check 12 drafts and publish 6 times a minute; a case checks twice and publishes once. */
const CASES_PER_ACCOUNT = 5;

type Reply = { status: number; body: unknown };
type Call = (method: string, path: string, payload?: object) => Promise<Reply>;
export type Outcome = Record<string, unknown>;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What `at("a", "b")` reads from a reply's body, or undefined. */
function read(value: unknown, ...keys: string[]): unknown {
  return keys.reduce<unknown>((inner, key) => (isObject(inner) ? inner[key] : undefined), value);
}

const IDENTITIES = new Set(["systemId", "versionId"]);
const TIMES = new Set(["createdAt", "updatedAt", "exportedAt"]);

/** Replaces what every publication gets anew, keeping whether it was there. */
export function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => {
      if (typeof inner !== "string") return [key, normalize(inner)];
      if (IDENTITIES.has(key)) return [key, "<id>"];
      if (TIMES.has(key)) return [key, "<time>"];
      return [key, key === "checksum" ? "<checksum>" : inner];
    }),
  );
}

/** Each place where two values differ, as `path: left ≠ right`. Object key order does not matter. */
export function differences(left: unknown, right: unknown, path = ""): string[] {
  if (Array.isArray(left) && Array.isArray(right)) {
    return Array.from({ length: Math.max(left.length, right.length) }, (_, index) =>
      differences(left[index], right[index], `${path}/${index}`),
    ).flat();
  }
  if (isObject(left) && isObject(right)) {
    return [...new Set([...Object.keys(left), ...Object.keys(right)])]
      .sort()
      .flatMap((key) => differences(left[key], right[key], `${path}/${key}`));
  }
  if (Object.is(left, right)) return [];
  const show = (value: unknown) => (JSON.stringify(value) ?? "nothing").slice(0, 200);
  return [`${path || "/"}: ${show(left)} ≠ ${show(right)}`];
}

/** A refusal's findings: the current app puts them in `error`, the rewrite in `error.details`. */
const findings = (body: unknown) =>
  read(body, "error", "diagnostics") ?? read(body, "error", "details", "diagnostics");

const refusal = ({ status, body }: Reply): Outcome => ({ status, diagnostics: findings(body) });

/** The package without its identifiers, and whether its checksum is the one its content gives. */
function packageOutcome(value: unknown): Outcome {
  const checksum = read(value, "integrity", "checksum");
  return {
    package: normalize(value),
    checksumMatches: isObject(value) && checksum === calculatePackageChecksum(value as never),
  };
}

const workspaceOutcome = ({ status, body }: Reply): Outcome => ({
  status,
  name: read(body, "system", "name"),
  document: read(body, "draft", "document"),
  assessment: read(body, "assessment"),
});

async function openAccount(target: Target, base: string): Promise<Call> {
  const paths = PATHS[target];
  const origin = new URL(base).origin;
  const send = async (method: string, path: string, headers: Record<string, string>, payload?: object) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: payload === undefined ? headers : { ...headers, "content-type": "application/json" },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    return { response, status: response.status, body: (await response.json()) as unknown };
  };
  const signIn = await send(
    "POST",
    paths.signIn,
    {},
    {
      code: `code-publisher-${randomBytes(4).toString("hex")}`,
      redirectUri: `${origin}/cb`,
    },
  );
  const cookie = signIn.response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  const issued = await send(
    "POST",
    paths.tokens,
    { cookie, origin },
    {
      label: "Publish parity",
      scopes: ["systems:read", "systems:write"],
      expiresInDays: 1,
    },
  );
  const token = read(issued.body, "token");
  if (typeof token !== "string") throw new Error(`${base} gave no token (${issued.status})`);
  return async (method, path, payload) => {
    const { status, body } = await send(
      method,
      `/api/v1${path}`,
      { authorization: `Bearer ${token}` },
      payload,
    );
    if (status === 429 || status >= 500) throw new Error(`${base} answered ${status} to ${method} ${path}`);
    return { status, body };
  };
}

/** Takes one fixture through validate, create, save, preview, publish and export. */
async function play(call: Call, fixture: PublishCase): Promise<Outcome> {
  const outcome: Outcome = {};
  const command = { idempotencyKey: randomUUID() };
  let opened: Reply;
  if ("exported" in fixture) {
    const source = { kind: "import", content: JSON.stringify(fixture.exported) };
    opened = await call("POST", "/systems", { source, ...command });
    if (opened.status !== 201) return { opened: refusal(opened) };
  } else {
    const { document } = fixture;
    const checked = await call("POST", "/systems/validate", { document });
    outcome.validated = { status: checked.status, ...(isObject(checked.body) ? checked.body : {}) };
    const created = await call("POST", "/systems", { name: "Publish parity", ...command });
    const id = String(read(created.body, "system", "systemId"));
    opened = await call("PUT", `/systems/${id}/draft`, {
      document,
      expectedRevision: read(created.body, "draft", "revision"),
    });
    if (opened.status !== 200) return { ...outcome, opened: refusal(opened) };
  }
  outcome.opened = workspaceOutcome(opened);
  const system = `/systems/${String(read(opened.body, "system", "systemId"))}`;

  const preview = await call("POST", `${system}/preview`);
  outcome.previewed =
    preview.status === 200
      ? { status: 200, ...packageOutcome(read(preview.body, "package")) }
      : refusal(preview);

  const published = await call("POST", `${system}/publish`, {
    expectedRevision: read(opened.body, "draft", "revision"),
    semanticVersion: "1.0.0",
    releaseNotes: "Publish parity",
    idempotencyKey: randomUUID(),
  });
  if (published.status !== 201) return { ...outcome, published: refusal(published) };
  outcome.published = { status: 201, version: normalize(published.body) };

  const exported = await call("GET", `/system-versions/${String(read(published.body, "versionId"))}/export`);
  const { package: content, ...envelope } = isObject(exported.body) ? exported.body : {};
  outcome.exported = {
    status: exported.status,
    envelope: normalize(envelope),
    ...packageOutcome(content),
    checksumPublished: read(content, "integrity", "checksum") === read(published.body, "checksum"),
  };
  return outcome;
}

/** Whether the reference did with a fixture what the fixture is there for. */
export function unexpected(expected: PublishCase["expect"], outcome: Outcome): string[] {
  const wanted: Outcome =
    expected === "publishes"
      ? {
          "opened/assessment/valid": true,
          "previewed/checksumMatches": true,
          "exported/checksumMatches": true,
          "exported/checksumPublished": true,
        }
      : expected === "invalid"
        ? { "opened/assessment/valid": false, "previewed/status": 422, "published/status": 422 }
        : { "opened/status": 422 };
  return Object.entries(wanted).flatMap(([path, value]) =>
    differences(value, read(outcome, ...path.split("/")), `reference /${path}`),
  );
}

/**
 * The rewrite names the place in the draft when it refuses a preview or a
 * publication; the current app names it only in the draft's assessment
 * (decision W24).
 */
const NAMES_THE_PLACE = /^\/(previewed|published)\/diagnostics\/\d+\/path: "" ≠ "\/.+"$/;

/** What differs, less what is meant to. */
export const unintended = (found: readonly string[]): string[] =>
  found.filter((line) => !NAMES_THE_PLACE.test(line));

async function playAll(target: Target, base: string, cases: readonly PublishCase[]): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  let account: Call | undefined;
  for (const [index, fixture] of cases.entries()) {
    if (account === undefined || index % CASES_PER_ACCOUNT === 0) account = await openAccount(target, base);
    outcomes.push(await play(account, fixture));
  }
  return outcomes;
}

function parseServer(argument: string | undefined): { target: Target; base: string } {
  const [, target, base] = argument?.match(/^(old|next)=(https?:\/\/.+?)\/?$/) ?? [];
  if (target === undefined || base === undefined) {
    throw new Error("Usage: node tools/parity/publish.ts old=<base URL> next=<base URL>");
  }
  return { target: target as Target, base };
}

if (import.meta.main) {
  const reference = parseServer(process.argv[2]);
  const candidate = parseServer(process.argv[3]);
  const cases = await publishCases();
  const [left, right] = await Promise.all(
    [reference, candidate].map(({ target, base }) => playAll(target, base, cases)),
  );
  let differing = 0;
  for (const [index, fixture] of cases.entries()) {
    const found = [
      ...unexpected(fixture.expect, left?.[index] ?? {}),
      ...unintended(differences(left?.[index], right?.[index])),
    ];
    if (found.length === 0) continue;
    differing += 1;
    console.error(`${fixture.name}: ${found.length} differences`);
    for (const line of found.slice(0, 20)) console.error(`  ${line}`);
  }
  console.info(`${cases.length} fixtures compared, ${differing} differ`);
  if (differing > 0) process.exitCode = 1;
}
