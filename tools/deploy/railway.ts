/**
 * Puts a commit that passed CI on Railway and looks whether it works there.
 * The deployment workflows run it:
 *
 *   node tools/deploy/railway.ts select main|pr|production [<pull request>|<commit>]
 *   node tools/deploy/railway.ts deploy <folder> <commit> acceptance|production
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const COMMIT = /^[0-9a-f]{40}$/;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const OVER = ["FAILED", "CRASHED", "REMOVED", "REMOVING", "SKIPPED", "NEEDS_APPROVAL"];

export type Run = {
  head_sha: string;
  head_branch?: string;
  event: string;
  conclusion: string;
  head_repository?: { full_name: string };
};
export type Deployment = { id: string; status: string };
export type Tier = "acceptance" | "production";
type Wanted = {
  event: string;
  branch?: string | undefined;
  sha?: string | undefined;
  repository?: string | undefined;
};

export function selectVerifiedCommit(
  runs: readonly Run[],
  { event, branch, sha, repository }: Wanted,
): string {
  const run = runs.find(
    (candidate) =>
      candidate.conclusion === "success" &&
      candidate.event === event &&
      (branch === undefined || candidate.head_branch === branch) &&
      (sha === undefined || candidate.head_sha === sha) &&
      (repository === undefined || candidate.head_repository?.full_name === repository),
  );
  if (run === undefined || !COMMIT.test(run.head_sha)) throw new Error("This commit did not pass CI.");
  return run.head_sha;
}

export async function waitForDeployment(
  id: string,
  list: () => readonly Deployment[],
  pause: (ms: number) => Promise<unknown> = delay,
): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const deployments = list();
    const deployment = deployments.find((entry) => entry.id === id);
    if (deployment !== undefined && deployments[0]?.id !== id)
      throw new Error(`Another deployment took the place of ${id}.`);
    if (deployment?.status === "SUCCESS") return;
    if (deployment !== undefined && OVER.includes(deployment.status))
      throw new Error(`Deployment ${id} is ${deployment.status}.`);
    await pause(10_000);
  }
  throw new Error(`Deployment ${id} takes too long.`);
}

function originOf(url: string): string {
  const { origin, protocol } = new URL(url);
  if (protocol !== "https:" || origin !== url.replace(/\/$/, ""))
    throw new Error("The address of the site is HTTPS, without a path.");
  return origin;
}

const isTier = (value: unknown): value is Tier => value === "acceptance" || value === "production";

/** Whether the site answers, serves the client, and lets in whom it should: test accounts, or nobody. */
export async function verifyHosted(
  url: string,
  tier: Tier,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<void> {
  const origin = originOf(url);
  const ask = (path: string, init: RequestInit = {}) =>
    fetcher(origin + path, { redirect: "error", signal: AbortSignal.timeout(15_000), ...init });

  const ready = await ask("/health/ready");
  if (!ready.ok || (await ready.json()).status !== "ok") throw new Error("The server is not ready.");
  const page = await ask("/");
  await page.body?.cancel();
  if (!page.ok || !page.headers.get("content-type")?.includes("text/html"))
    throw new Error("The client is not there.");

  const signIn = await ask("/api/dev/signin", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code: "code-dev", redirectUri: `${origin}/cb` }),
  });
  await signIn.body?.cancel();
  const cookie = signIn.headers.get("set-cookie")?.split(";", 1)[0];
  const session = async (): Promise<string> => {
    const answer = await ask("/api/v1/session", cookie === undefined ? {} : { headers: { cookie } });
    if (!answer.ok) throw new Error("The session cannot be read.");
    return (await answer.json()).state;
  };
  let state: string;
  let signedOut = true;
  try {
    state = await session();
  } finally {
    if (cookie !== undefined)
      signedOut = (await ask("/api/v1/session", { method: "DELETE", headers: { origin, cookie } })).ok;
  }
  if (!signedOut) throw new Error("The test account cannot be signed out.");
  if (tier === "production") {
    if (state !== "anonymous" || cookie !== undefined || signIn.ok)
      throw new Error("Production lets a test account in.");
    return;
  }
  if (!signIn.ok || cookie === undefined || state !== "authenticated")
    throw new Error("The test account cannot sign in.");
  if ((await session()) !== "anonymous") throw new Error("The session goes on after signing out.");
}

function run(command: string, args: readonly string[], cwd?: string): string {
  return execFileSync(command, args, {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 8 * 1024 * 1024,
    ...(cwd !== undefined && { cwd }),
  }).trim();
}

function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`${name} is not set.`);
  return value;
}

type PullRequest = {
  state: string;
  base: { ref: string };
  head: { sha: string; repo: { full_name: string } | null };
};

function resolveCommit(kind: string | undefined, wanted: string | undefined): string {
  const repository = setting("GITHUB_REPOSITORY");
  const api = <T>(path: string, fields: readonly string[] = []): T =>
    JSON.parse(
      run("gh", [
        "api",
        "--method",
        "GET",
        `repos/${repository}/${path}`,
        ...fields.flatMap((field) => ["-f", field]),
      ]),
    );
  let sha: string | undefined;
  if (kind === "pr") {
    if (!/^[1-9][0-9]*$/.test(wanted ?? "")) throw new Error("Name the number of a pull request.");
    const { state, base, head } = api<PullRequest>(`pulls/${wanted}`);
    if (state !== "open" || base.ref !== "main" || head.repo?.full_name !== repository)
      throw new Error("The pull request has to be open, from this repository, and for main.");
    sha = head.sha;
  } else if (kind === "production") sha = wanted;
  else if (kind !== "main") throw new Error("Choose main, pr or production.");
  if (kind !== "main" && !COMMIT.test(sha ?? "")) throw new Error("Name the full ID of a commit.");

  const event = kind === "pr" ? "pull_request" : "push";
  const branch = event === "push" ? "main" : undefined;
  const { workflow_runs: runs } = api<{ workflow_runs: Run[] }>("actions/workflows/ci.yml/runs", [
    `event=${event}`,
    "status=success",
    "per_page=50",
    ...(branch === undefined ? [] : [`branch=${branch}`]),
    ...(sha === undefined ? [] : [`head_sha=${sha}`]),
  ]);
  const verified = selectVerifiedCommit(runs, { event, branch, sha, repository });
  if (
    branch !== undefined &&
    !["ahead", "identical"].includes(api<{ status: string }>(`compare/${verified}...main`).status)
  )
    throw new Error("The commit is not in main.");
  return verified;
}

async function deploy(cwd: string, sha: string, tier: Tier): Promise<void> {
  const [project, environment, service] = ["PROJECT", "ENVIRONMENT", "SERVICE"].map((name) => {
    const id = setting(`RAILWAY_${name}_ID`);
    if (!ID.test(id)) throw new Error(`RAILWAY_${name}_ID is not an ID.`);
    return id;
  }) as [string, string, string];
  setting("RAILWAY_TOKEN");
  const where = ["--project", project, "--environment", environment, "--service", service];
  const url = setting("RAILWAY_APP_URL");
  originOf(url);
  if (!COMMIT.test(sha) || run("git", ["rev-parse", "HEAD"], cwd) !== sha)
    throw new Error("The folder does not hold the commit.");

  const list = (): Deployment[] =>
    JSON.parse(run("railway", ["deployment", "list", ...where, "--limit", "20", "--json"]));
  const { deploymentId: id } = JSON.parse(
    run("railway", ["up", ...where, "--detach", "--json", "--message", `Sweetroll ${tier} ${sha}`], cwd),
  ) as { deploymentId?: string };
  if (id === undefined || !ID.test(id)) throw new Error("Railway gave no ID for the deployment.");
  appendFileSync(
    setting("GITHUB_STEP_SUMMARY"),
    `\n- ${tier}: \`${sha}\` → \`${id}\` ([open the app](${url}))\n`,
  );
  await waitForDeployment(id, list);
  await verifyHosted(url, tier);
  if (list()[0]?.id !== id) throw new Error("Another deployment came in between.");
}

if (import.meta.main) {
  const [action, first, second, tier] = process.argv.slice(2);
  if (action === "select") appendFileSync(setting("GITHUB_OUTPUT"), `sha=${resolveCommit(first, second)}\n`);
  else if (action === "deploy" && first !== undefined && second !== undefined && isTier(tier))
    await deploy(first, second, tier);
  else throw new Error("Choose select or deploy; see the top of this file.");
}
