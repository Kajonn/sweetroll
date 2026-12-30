/** What the load runs have in common: rules to play with, checked answers and the report. */
import { randomUUID } from "node:crypto";

import { d20Document } from "../../packages/rules/src/package/fixtures/index.ts";
import { type Call, openAccount, parseServer, read, type Server } from "../parity/accounts.ts";
import { type Kind, overTarget, summarize, type Timings } from "./measure.ts";

export const command = () => ({ idempotencyKey: randomUUID() });
export const noTimings = (): Timings => ({ read: [], write: [], roll: [] });

export async function expectStatus(wanted: number, reply: ReturnType<Call>): Promise<unknown> {
  const { status, body } = await reply;
  if (status !== wanted) throw new Error(`Expected ${wanted}, got ${status}: ${JSON.stringify(body)}`);
  return body;
}

/** Publishes rules that everyone with the link may use, and returns the version. */
export async function publishRules(server: Server): Promise<string> {
  const author = await openAccount(server, ["systems:read", "systems:write"]);
  const created = await expectStatus(201, author("POST", "/systems", { name: "Load", ...command() }));
  const path = `/systems/${read(created, "system", "systemId")}`;
  await expectStatus(200, author("PUT", `${path}/draft`, { document: d20Document, expectedRevision: 1 }));
  const publication = { expectedRevision: 2, semanticVersion: "1.0.0", ...command() };
  const published = await expectStatus(201, author("POST", `${path}/publish`, publication));
  await expectStatus(200, author("PUT", `${path}/sharing`, { access: "link" }));
  return String(read(published, "versionId"));
}

/** Measures the servers one after the other and prints the times. Fails when one is over a target. */
export async function report(
  names: readonly string[],
  measure: (server: Server) => Promise<Timings>,
  targets: Record<Kind, number>,
): Promise<void> {
  const servers = names.map(parseServer);
  if (servers.length === 0) throw new Error("Name at least one server, as next=http://127.0.0.1:4820.");
  for (const server of servers) {
    const summary = summarize(await measure(server));
    for (const [kind, { count, p50, p95, max }] of Object.entries(summary)) {
      const [half, most, all] = [p50, p95, max].map((time) => time.toFixed(1));
      const target = targets[kind as Kind];
      console.log(
        `${server.target}  ${kind.padEnd(5)}  ${count} requests  p50 ${half} ms  p95 ${most} ms (target ${target})  max ${all} ms`,
      );
    }
    if (overTarget(summary, targets).length > 0) process.exitCode = 1;
  }
}
