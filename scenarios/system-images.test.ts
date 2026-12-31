import { createHash, randomUUID } from "node:crypto";
import type { SystemDocumentV1, SystemExportV1 } from "@sweetroll/rules/schema";
import sharp from "sharp";
import { expect } from "vitest";
import { emberTrailDocument } from "./fixtures/ember-trail/document.ts";
import { type ScenarioActor, scenario } from "./runner.ts";

/**
 * Art on a system's item templates through public API v1: upload, replace and
 * remove on the draft, exact art in published versions, and art that travels
 * with clones and exports.
 */
type Image = {
  fileId: string;
  description: string;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  sizeBytes: number;
  checksum: string;
};
type ImageState = { revision: number; image: Image | null };
type Workspace = { system: { systemId: string }; draft: { revision: number; document: SystemDocumentV1 } };

const creatorScopes = ["systems:read", "systems:write"] as const;
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const artOf = (workspace: Workspace) =>
  workspace.draft.document.templates.find((template) => template.id === "hatchet")!.image;

async function emberTrail(creator: ScenarioActor): Promise<{ systemId: string; revision: number }> {
  const { system } = await creator.command<Workspace>("POST /systems", { name: "Ember Trail" }, 201);
  const saved = await creator.json<Workspace>(`PUT /systems/${system.systemId}/draft`, {
    document: emberTrailDocument,
    expectedRevision: 1,
  });
  return { systemId: system.systemId, revision: saved.draft.revision };
}

const publish = (
  creator: ScenarioActor,
  systemId: string,
  expectedRevision: number,
  semanticVersion = "1.0.0",
) =>
  creator.command<{ versionId: string }>(
    `POST /systems/${systemId}/publish`,
    { expectedRevision, semanticVersion },
    201,
  );

scenario(
  "System art: upload, publish, replace and remove",
  async ({ actor, phase, png }) => {
    const creator = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);
    const { systemId, revision } = await emberTrail(creator);
    const art = `/systems/${systemId}/templates/hatchet/image` as const;

    await phase("Upload");
    expect(await creator.json(`GET ${art}`)).toEqual({ revision, image: null });
    const upload = {
      description: "A worn hatchet",
      contentType: "image/png",
      dataBase64: await png("#7a4b2a"),
      expectedRevision: revision,
      idempotencyKey: randomUUID(),
    };
    const first = await creator.json<ImageState>(`PUT ${art}`, upload);
    expect(first).toMatchObject({
      revision: revision + 1,
      image: { description: "A worn hatchet", contentType: "image/png", width: 48, height: 32 },
    });
    const image = first.image!;
    expect(await creator.json(`PUT ${art}`, upload)).toEqual(first);
    await creator.status(`PUT ${art}`, 409, { ...upload, description: "Another hatchet" });
    await creator.status(`PUT ${art}`, 409, { ...upload, idempotencyKey: randomUUID() });
    expect(artOf(await creator.json<Workspace>(`GET /systems/${systemId}`))).toEqual(image);

    await phase("Download");
    const full = await creator.download(`GET ${art}/${image.fileId}`);
    expect(full.contentType).toContain("image/png");
    expect(full.bytes.length).toBe(image.sizeBytes);
    expect(sha256(full.bytes)).toBe(image.checksum);
    const thumbnail = await creator.download(`GET ${art}/${image.fileId}/thumbnail`);
    expect(thumbnail.contentType).toContain("image/webp");
    expect((await sharp(thumbnail.bytes).metadata()).format).toBe("webp");
    await creator.status(`GET ${art}/${randomUUID()}`, 404);
    await creator.status(`GET /systems/${systemId}/templates/spear/image/${image.fileId}`, 404);
    await stranger.status(`GET ${art}/${image.fileId}`, 404);

    await phase("Refuse files that are not safe images");
    const attempt = {
      description: "Not an image",
      contentType: "image/png",
      expectedRevision: first.revision,
    };
    await creator.status(`PUT ${art}`, 422, {
      ...attempt,
      dataBase64: Buffer.from("plain text").toString("base64"),
      idempotencyKey: randomUUID(),
    });
    // The bytes decide: a PNG sent as a JPEG is refused too.
    await creator.status(`PUT ${art}`, 422, {
      ...attempt,
      contentType: "image/jpeg",
      dataBase64: await png("#000000"),
      idempotencyKey: randomUUID(),
    });
    const wide = await sharp({ create: { width: 4097, height: 1, channels: 3, background: "#000000" } })
      .png()
      .toBuffer();
    await creator.status(`PUT ${art}`, 422, {
      ...attempt,
      dataBase64: wide.toString("base64"),
      idempotencyKey: randomUUID(),
    });
    await creator.status(`PUT /systems/${systemId}/templates/no_such_item/image`, 404, {
      ...attempt,
      dataBase64: await png("#000000"),
      idempotencyKey: randomUUID(),
    });
    await stranger.status(`PUT ${art}`, 404, {
      ...attempt,
      dataBase64: await png("#000000"),
      idempotencyKey: randomUUID(),
    });
    expect(await creator.json(`GET ${art}`)).toEqual(first);

    await phase("A published version keeps its art");
    const { versionId } = await publish(creator, systemId, first.revision);
    const pinned = `/system-versions/${versionId}/templates/hatchet/image/${image.fileId}` as const;
    await stranger.status(`GET ${pinned}`, 404);
    await creator.json(`PUT /systems/${systemId}/sharing`, { access: "link" });
    const second = await creator.command<ImageState>(`PUT ${art}`, {
      description: "A bright hatchet",
      contentType: "image/png",
      dataBase64: await png("#c0c0c0"),
      expectedRevision: first.revision,
    });
    expect(second.image!.fileId).not.toBe(image.fileId);
    await creator.status(`GET ${art}/${image.fileId}`, 404);
    expect((await stranger.download(`GET ${pinned}`)).bytes).toEqual(full.bytes);
    expect((await stranger.download(`GET ${pinned}/thumbnail`)).bytes).toEqual(thumbnail.bytes);

    await phase("Remove");
    await creator.status(`DELETE ${art}`, 409, {
      expectedRevision: first.revision,
      idempotencyKey: randomUUID(),
    });
    const removal = { expectedRevision: second.revision, idempotencyKey: randomUUID() };
    const removed = await creator.json<ImageState>(`DELETE ${art}`, removal);
    expect(removed).toEqual({ revision: second.revision + 1, image: null });
    expect(await creator.json(`DELETE ${art}`, removal)).toEqual(removed);
    await creator.status(`GET ${art}/${second.image!.fileId}`, 404);
    expect((await stranger.download(`GET ${pinned}`)).bytes).toEqual(full.bytes);
  },
  { usesFixture: false },
);

scenario(
  "System art: travels with clones and exports",
  async ({ actor, phase, png }) => {
    const creator = await actor("eve", creatorScopes);
    const stranger = await actor("bob", creatorScopes);
    const { systemId, revision } = await emberTrail(creator);
    const placed = await creator.command<ImageState>(`PUT /systems/${systemId}/templates/hatchet/image`, {
      description: "A worn hatchet",
      contentType: "image/png",
      dataBase64: await png("#7a4b2a"),
      expectedRevision: revision,
    });
    const image = placed.image!;
    const { versionId } = await publish(creator, systemId, placed.revision);

    await phase("Export and import");
    const exported = await creator.json<SystemExportV1>(`GET /system-versions/${versionId}/export`);
    expect(exported.images).toMatchObject([
      { fileId: image.fileId, checksum: image.checksum, contentType: "image/png" },
    ]);
    const importOf = (content: SystemExportV1) => ({
      source: { kind: "import", content: JSON.stringify(content) },
      idempotencyKey: randomUUID(),
    });
    const imported = await stranger.json<Workspace>("POST /systems", importOf(exported), 201);
    const copy = artOf(imported)!;
    // The importer gets a copy of their own, not a link to the creator's file.
    expect(copy.fileId).not.toBe(image.fileId);
    expect(copy).toMatchObject({ description: image.description, width: image.width, height: image.height });
    await stranger.download(
      `GET /systems/${imported.system.systemId}/templates/hatchet/image/${copy.fileId}`,
    );
    await stranger.status("POST /systems", 422, importOf({ ...exported, images: [] }));

    await phase("A draft cannot borrow someone else's art");
    const forged = structuredClone(imported.draft.document);
    forged.templates.find((template) => template.id === "hatchet")!.image = image;
    await stranger.status(`PUT /systems/${imported.system.systemId}/draft`, 422, {
      expectedRevision: imported.draft.revision,
      document: forged,
    });
    expect(artOf(await stranger.json<Workspace>(`GET /systems/${imported.system.systemId}`))).toEqual(copy);

    await phase("Clone, then delete the original");
    const clone = await creator.command<Workspace>(
      "POST /systems",
      { source: { kind: "clone", versionId } },
      201,
    );
    expect(artOf(clone)).toEqual(image);
    const before = await creator.download(`GET /systems/${systemId}/templates/hatchet/image/${image.fileId}`);
    await creator.json(`DELETE /systems/${systemId}`);
    await creator.status(`GET /system-versions/${versionId}/templates/hatchet/image/${image.fileId}`, 404);
    expect(
      (
        await creator.download(
          `GET /systems/${clone.system.systemId}/templates/hatchet/image/${image.fileId}`,
        )
      ).bytes,
    ).toEqual(before.bytes);
  },
  { usesFixture: false },
);
