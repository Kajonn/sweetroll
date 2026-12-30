import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { trailDocument } from "./trail.ts";

// What the tests need to exist, made through the API as the person of a page.

/** Asks the API with the sign-in of the page. */
export async function api<Answer = Record<string, never>>(
  page: Page,
  method: string,
  path: string,
  data?: object,
): Promise<Answer> {
  const response = await page.request.fetch(`/api/v1${path}`, {
    method,
    headers: { origin: new URL(page.url()).origin },
    ...(data === undefined ? {} : { data }),
  });
  expect(response.status(), `${method} ${path}: ${await response.text()}`).toBeLessThan(300);
  return response.status() === 204 ? ({} as Answer) : response.json();
}

const key = () => ({ idempotencyKey: randomUUID() });

/** Publishes a system and makes someone named Rowan on it. */
async function characterOn(page: Page, versionId: string): Promise<string> {
  const { entities } = await api<{ entities: { id: string }[] }>(
    page,
    "GET",
    `/characters/creation-options?systemVersionId=${versionId}`,
  );
  const { characterId } = await api<{ characterId: string }>(page, "POST", "/characters", {
    systemVersionId: versionId,
    entityDefinitionId: entities[0]?.id,
    name: "Rowan",
    ...key(),
  });
  return characterId;
}

type Draft = { system: { systemId: string }; draft: { revision: number } };

async function published(page: Page, systemId: string, expectedRevision: number): Promise<string> {
  const { versionId } = await api<{ versionId: string }>(page, "POST", `/systems/${systemId}/publish`, {
    expectedRevision,
    semanticVersion: "1.0.0",
    ...key(),
  });
  return versionId;
}

/** A character on a published copy of a starter system. */
export async function character(page: Page): Promise<string> {
  const { templates } = await api<{ templates: { name: string; versionId: string }[] }>(
    page,
    "GET",
    "/templates",
  );
  const versionId = templates.find(({ name }) => name.includes("d20"))?.versionId ?? templates[0]?.versionId;
  const { system, draft } = await api<Draft>(page, "POST", "/systems", {
    source: { kind: "clone", versionId },
    ...key(),
  });
  return characterOn(page, await published(page, system.systemId, draft.revision));
}

/** Publishes a system of the tests and returns its version. */
export async function publish(page: Page, document: SystemDocumentV1): Promise<string> {
  const { name } = document.metadata;
  const { system, draft } = await api<Draft>(page, "POST", "/systems", { name, ...key() });
  const saved = await api<{ draft: { revision: number } }>(page, "PUT", `/systems/${system.systemId}/draft`, {
    document,
    expectedRevision: draft.revision,
  });
  return published(page, system.systemId, saved.draft.revision);
}

/** Rowan on the Winter Trail, a system with one of everything. */
export const trailCharacter = async (page: Page): Promise<string> =>
  characterOn(page, await publish(page, trailDocument));

/** Opens a campaign on the rules of a character, and brings the character into it. */
export async function campaignWith(page: Page, characterId: string, title: string): Promise<string> {
  type Sheet = { systemVersionId: string; revision: number };
  const { systemVersionId, revision } = await api<Sheet>(page, "GET", `/characters/${characterId}`);
  const { campaignId } = await api<{ campaignId: string }>(page, "POST", "/campaigns", {
    title,
    systemVersionId,
    ...key(),
  });
  await api(page, "POST", `/campaigns/${campaignId}/characters/${characterId}/adopt`, {
    expectedCharacterRevision: revision,
    expectedCampaignRevision: 1,
    acknowledgedDisclosure: true,
    ...key(),
  });
  return campaignId;
}
