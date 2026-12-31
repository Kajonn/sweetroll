import { randomUUID } from "node:crypto";
import type { APIRequestContext, BrowserContext, Locator, Page } from "playwright-core";

export type Role = "player" | "gm";

/** A character and a campaign to measure, created fresh for each measurement. */
export type Prepared = { sheetPath: string; campaignPath: string; campaignTitle: string };

/** Requests under this path are calls of the API; the others load the client. */
export const API_PATHS = ["/api/"] as const;
/** The name of the first roll button on the measured sheet. */
export const ROLL_BUTTON = "Check";

async function postJson(request: APIRequestContext, baseUrl: string, path: string, data: unknown) {
  const response = await request.post(new URL(path, baseUrl).href, {
    data,
    headers: { Origin: new URL(baseUrl).origin },
  });
  if (!response.ok()) throw new Error(`POST ${path}: ${response.status()} ${await response.text()}`);
  return (await response.json()) as Record<string, unknown>;
}

const CODES: Record<Role, string> = { player: "code-ada", gm: "code-bob" };

/** The version of the d20 starter that someone published as a system of their own. */
async function ownVersion(request: APIRequestContext, baseUrl: string): Promise<string> {
  const answer = await request.get(new URL("/api/v1/templates", baseUrl).href);
  const { templates } = (await answer.json()) as { templates: { name: string; versionId: string }[] };
  const starter = templates.find(({ name }) => name.includes("d20")) ?? templates[0];
  const { system, draft } = (await postJson(request, baseUrl, "/api/v1/systems", {
    source: { kind: "clone", versionId: starter?.versionId },
    idempotencyKey: randomUUID(),
  })) as { system: { systemId: string }; draft: { revision: number } };
  const { versionId } = await postJson(request, baseUrl, `/api/v1/systems/${system.systemId}/publish`, {
    semanticVersion: "1.0.0",
    expectedRevision: draft.revision,
    idempotencyKey: randomUUID(),
  });
  return versionId as string;
}

export async function signIn(context: BrowserContext, baseUrl: string, role: Role): Promise<void> {
  await postJson(context.request, baseUrl, "/api/dev/signin", {
    code: CODES[role],
    redirectUri: new URL("/cb", baseUrl).href,
  });
}

export async function prepare(
  player: BrowserContext,
  gm: BrowserContext,
  baseUrl: string,
): Promise<Prepared> {
  const { characterId } = await postJson(player.request, baseUrl, "/api/v1/characters", {
    systemVersionId: await ownVersion(player.request, baseUrl),
    entityDefinitionId: "character",
    name: "Baseline hero",
    idempotencyKey: randomUUID(),
  });
  const campaignTitle = `Baseline campaign ${randomUUID().slice(0, 8)}`;
  const { campaignId } = await postJson(gm.request, baseUrl, "/api/v1/campaigns", {
    title: campaignTitle,
    systemVersionId: await ownVersion(gm.request, baseUrl),
    idempotencyKey: randomUUID(),
  });
  return {
    sheetPath: `/characters/${characterId}`,
    campaignPath: `/campaigns/${campaignId}`,
    campaignTitle,
  };
}

/** Something that shows the GM's campaign screen has loaded. */
export const campaignReady = (page: Page, { campaignTitle }: Prepared): Locator =>
  page.getByRole("heading", { name: campaignTitle }).first();
