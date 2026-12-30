import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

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

/** A character on a published copy of a starter system. */
export async function character(page: Page): Promise<string> {
  const { templates } = await api<{ templates: { name: string; versionId: string }[] }>(
    page,
    "GET",
    "/templates",
  );
  const versionId = templates.find(({ name }) => name.includes("d20"))?.versionId ?? templates[0]?.versionId;
  const system = await api<{ system: { systemId: string }; draft: { revision: number } }>(
    page,
    "POST",
    "/systems",
    { source: { kind: "clone", versionId }, ...key() },
  );
  const published = await api<{ versionId: string }>(
    page,
    "POST",
    `/systems/${system.system.systemId}/publish`,
    {
      expectedRevision: system.draft.revision,
      semanticVersion: "1.0.0",
      ...key(),
    },
  );
  const { entities } = await api<{ entities: { id: string }[] }>(
    page,
    "GET",
    `/characters/creation-options?systemVersionId=${published.versionId}`,
  );
  const { characterId } = await api<{ characterId: string }>(page, "POST", "/characters", {
    systemVersionId: published.versionId,
    entityDefinitionId: entities[0]?.id,
    name: "Rowan",
    ...key(),
  });
  return characterId;
}
