import { describe, expect, it } from "vitest";
import { type Run, selectVerifiedCommit, type Tier, verifyHosted, waitForDeployment } from "./railway.ts";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const id = "11111111-1111-1111-1111-111111111111";
const repository = "Kajonn/sweetroll";

describe("the commit to deploy", () => {
  it("is the last one of main that passed CI", () => {
    const onMain = { event: "push", head_branch: "main" };
    const runs: Run[] = [
      { ...onMain, head_sha: other, conclusion: "failure" },
      { ...onMain, head_sha: sha, conclusion: "success" },
    ];
    expect(selectVerifiedCommit(runs, { event: "push", branch: "main" })).toBe(sha);
    expect(() => selectVerifiedCommit(runs, { event: "push", branch: "main", sha: other })).toThrow("CI");
  });

  it("is the head of the pull request, from this repository", () => {
    const wanted = { event: "pull_request", sha, repository };
    const passed: Run = {
      ...{ head_sha: sha, event: "pull_request", conclusion: "success" },
      head_repository: { full_name: repository },
    };
    expect(selectVerifiedCommit([passed], wanted)).toBe(sha);
    expect(() => selectVerifiedCommit([{ ...passed, head_sha: other }], wanted)).toThrow("CI");
    const fork = { ...passed, head_repository: { full_name: "fork/sweetroll" } };
    expect(() => selectVerifiedCommit([fork], wanted)).toThrow("CI");
  });
});

it("waits for its own deployment", async () => {
  const listed = (status: string) => [{ id, status }];
  let asked = 0;
  const list = () => {
    asked += 1;
    return listed(asked === 1 ? "BUILDING" : "SUCCESS");
  };
  await waitForDeployment(id, list, async () => {});
  expect(asked).toBe(2);
  await expect(waitForDeployment(id, () => listed("FAILED"))).rejects.toThrow("FAILED");
  const newer = [{ id: "newer", status: "BUILDING" }, ...listed("SUCCESS")];
  await expect(waitForDeployment(id, () => newer)).rejects.toThrow("Another");
});

/** A site that signs test accounts in, or refuses to. */
function site({ signsIn, forgets = true }: { signsIn: boolean; forgets?: boolean }) {
  const asked: string[] = [];
  let isSignedIn = false;
  const answer = async (url: string, { method = "GET", headers }: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    asked.push(`${method} ${path}`);
    if (path === "/health/ready") return Response.json({ status: "ok" });
    if (path === "/") return new Response("<!DOCTYPE html>", { headers: { "content-type": "text/html" } });
    if (path === "/api/dev/signin") {
      if (!signsIn) return Response.json({ error: { code: "not_found" } }, { status: 404 });
      isSignedIn = true;
      return Response.json({}, { headers: { "set-cookie": "session=made-up; HttpOnly" } });
    }
    expect(path).toBe("/api/v1/session");
    if (method === "DELETE") {
      isSignedIn = !forgets;
      return new Response(null, { status: 204 });
    }
    const isKnown = isSignedIn && new Headers(headers).has("cookie");
    return Response.json({ state: isKnown ? "authenticated" : "anonymous" });
  };
  const verify = (tier: Tier, url = "https://site.example.com") => verifyHosted(url, tier, answer);
  return { asked, verify };
}

describe("a site after its deployment", () => {
  it("lets a test account in and out on acceptance", async () => {
    const { asked, verify } = site({ signsIn: true });
    await verify("acceptance");
    expect(asked).toContain("DELETE /api/v1/session");
    await expect(site({ signsIn: false }).verify("acceptance")).rejects.toThrow("cannot sign in");
    await expect(site({ signsIn: true, forgets: false }).verify("acceptance")).rejects.toThrow("goes on");
  });

  it("lets nobody in on production, and leaves no session behind if it does", async () => {
    await site({ signsIn: false }).verify("production");
    const open = site({ signsIn: true });
    await expect(open.verify("production")).rejects.toThrow("lets a test account in");
    expect(open.asked).toContain("DELETE /api/v1/session");
  });

  it("is named by an HTTPS address without a path", async () => {
    const { verify } = site({ signsIn: true });
    await expect(verify("acceptance", "http://site.example.com")).rejects.toThrow("HTTPS");
    await expect(verify("acceptance", "https://site.example.com/app")).rejects.toThrow("HTTPS");
  });
});
