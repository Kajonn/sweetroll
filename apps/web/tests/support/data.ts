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
export async function characterOn(page: Page, versionId: string): Promise<string> {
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

/** Publishes the next version of the system that a character is on. */
export async function publishNext(
  page: Page,
  characterId: string,
  document: SystemDocumentV1,
  { version, notes }: { version: string; notes: string },
): Promise<{ systemId: string; versionId: string }> {
  const { systemVersionId } = await api<{ systemVersionId: string }>(
    page,
    "GET",
    `/characters/${characterId}`,
  );
  const { systemId } = await api<{ systemId: string }>(
    page,
    "GET",
    `/characters/creation-options?systemVersionId=${systemVersionId}`,
  );
  const { draft } = await api<Draft>(page, "GET", `/systems/${systemId}`);
  const saved = await api<Draft>(page, "PUT", `/systems/${systemId}/draft`, {
    document,
    expectedRevision: draft.revision,
  });
  const { versionId } = await api<{ versionId: string }>(page, "POST", `/systems/${systemId}/publish`, {
    expectedRevision: saved.draft.revision,
    semanticVersion: version,
    releaseNotes: notes,
    acknowledgeBreaking: !version.startsWith("1."),
    ...key(),
  });
  return { systemId, versionId };
}

/** Publishes an extension with one item for a version of a system. Returns its ID. */
export async function extend(
  page: Page,
  { systemId, versionId, name, item }: { systemId: string; versionId: string; name: string; item: string },
): Promise<string> {
  type Workspace = { extension: { extensionId: string }; draft: { revision: number; document: object } };
  const { extension, draft } = await api<Workspace>(page, "POST", `/systems/${systemId}/extensions`, {
    baseVersionId: versionId,
    name,
    ...key(),
  });
  const path = `/extensions/${extension.extensionId}`;
  const template = { kind: "item", id: item.toLowerCase(), label: item, fields: [], grantedActions: [] };
  const saved = await api<Workspace>(page, "PUT", `${path}/draft`, {
    document: { ...draft.document, templates: [template] },
    expectedRevision: draft.revision,
  });
  await api(page, "POST", `${path}/publish`, {
    expectedRevision: saved.draft.revision,
    semanticVersion: "1.0.0",
    ...key(),
  });
  return extension.extensionId;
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

/** A picture of one color, as a file from someone's device. */
export const picture = (page: Page, width: number, height: number) =>
  page
    .evaluate(
      ([width, height]) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        const pen = canvas.getContext("2d");
        if (pen === null) throw new Error("no canvas");
        pen.fillStyle = "#3a7";
        pen.fillRect(0, 0, width, height);
        return canvas.toDataURL("image/png").split(",")[1] ?? "";
      },
      [width, height] as const,
    )
    .then((data) => ({ name: "rowan.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") }));
