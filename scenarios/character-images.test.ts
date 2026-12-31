import { createHash, randomUUID } from "node:crypto";
import { derivedTemplateDocument } from "@sweetroll/rules/fixtures";
import sharp from "sharp";
import { expect } from "vitest";
import type { Revision } from "./publish.ts";
import { scenario } from "./runner.ts";

/**
 * A character's own pictures through public API v1: the portrait, and the art
 * of an item, which starts as the picture its template had when it was added.
 */
type Image = {
  fileId: string;
  description: string;
  contentType: string;
  width: number;
  height: number;
  sizeBytes: number;
  checksum: string;
};
type Portrait = { revision: number; portrait: Image | null };
type ItemArt = { revision: number; image: Image | null };
type Created = Revision & { characterId: string };

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const player = ["characters:read", "characters:write"] as const;

scenario("character images: set, replace and remove a portrait", async ({ actor, phase, png, versionId }) => {
  const ada = await actor("ada", player);
  const hero = await ada.command<Created>(
    "POST /characters",
    { name: "Aria", systemVersionId: versionId, entityDefinitionId: "character" },
    201,
  );
  const path = `/characters/${hero.characterId}` as const;
  const portrait = `${path}/portrait` as const;

  await phase("Upload");
  expect(await ada.json(`GET ${portrait}`)).toEqual({ revision: 0, portrait: null });
  await ada.status(`GET ${portrait}/thumbnail`, 404);
  const revisions = { expectedCharacterRevision: 1, expectedPortraitRevision: 0 };
  const upload = {
    ...revisions,
    description: "Aria at dusk",
    contentType: "image/png",
    dataBase64: await png("#7a4b2a"),
    idempotencyKey: randomUUID(),
  };
  const first = await ada.json<Portrait>(`PUT ${portrait}`, upload);
  expect(first).toMatchObject({
    revision: 1,
    portrait: { description: "Aria at dusk", contentType: "image/png", width: 48, height: 32 },
  });
  const face = first.portrait!;
  expect(await ada.json(`PUT ${portrait}`, upload)).toEqual(first);
  await ada.status(`PUT ${portrait}`, 409, { ...upload, description: "Another face" });
  await ada.status(`PUT ${portrait}`, 409, { ...upload, idempotencyKey: randomUUID() });
  expect(await ada.json(`GET ${portrait}`)).toEqual(first);
  // A portrait is not part of the sheet's own revision.
  expect(await ada.json(`GET ${path}`)).toMatchObject({ revision: 1 });

  await phase("Download");
  const full = await ada.download(`GET ${portrait}/${face.fileId}`);
  expect(full.contentType).toContain("image/png");
  expect(sha256(full.bytes)).toBe(face.checksum);
  const thumbnail = await ada.download(`GET ${portrait}/${face.fileId}/thumbnail`);
  expect((await sharp(thumbnail.bytes).metadata()).format).toBe("webp");
  expect((await ada.download(`GET ${portrait}/thumbnail`)).bytes).toEqual(thumbnail.bytes);
  await ada.status(`GET ${portrait}/${randomUUID()}`, 404);

  await phase("Refuse what is not a safe image");
  const again = {
    ...revisions,
    expectedPortraitRevision: 1,
    description: "Not an image",
    contentType: "image/png",
  };
  await ada.status(`PUT ${portrait}`, 422, {
    ...again,
    dataBase64: Buffer.from("plain text").toString("base64"),
    idempotencyKey: randomUUID(),
  });
  await ada.status(`PUT ${portrait}`, 422, {
    ...again,
    contentType: "image/jpeg",
    dataBase64: await png("#000000"),
    idempotencyKey: randomUUID(),
  });

  await phase("Replace, copy and remove");
  const second = await ada.command<Portrait>(`PUT ${portrait}`, {
    ...revisions,
    expectedPortraitRevision: 1,
    description: "Aria at dawn",
    contentType: "image/png",
    dataBase64: await png("#c0c0c0"),
  });
  expect(second.revision).toBe(2);
  await ada.status(`GET ${portrait}/${face.fileId}`, 404);
  const copy = await ada.command<Created>(`POST ${path}/duplicate`, {}, 201);
  const copied = `/characters/${copy.characterId}/portrait` as const;
  expect(await ada.json(`GET ${copied}`)).toEqual({ revision: 1, portrait: second.portrait });
  await ada.status(`DELETE ${portrait}`, 409, {
    ...revisions,
    expectedPortraitRevision: 1,
    idempotencyKey: randomUUID(),
  });
  const removal = { ...revisions, expectedPortraitRevision: 2, idempotencyKey: randomUUID() };
  const removed = await ada.json<Portrait>(`DELETE ${portrait}`, removal);
  expect(removed).toEqual({ revision: 3, portrait: null });
  expect(await ada.json(`DELETE ${portrait}`, removal)).toEqual(removed);
  await ada.status(`GET ${portrait}/${second.portrait!.fileId}`, 404);
  // The copy keeps the picture.
  expect(sha256((await ada.download(`GET ${copied}/${second.portrait!.fileId}`)).bytes)).toBe(
    second.portrait!.checksum,
  );

  await phase("An archived character keeps its portrait");
  await ada.command(`PATCH /characters/${copy.characterId}`, { command: "archive", expectedRevision: 1 });
  await ada.status(`DELETE ${copied}`, 409, {
    expectedCharacterRevision: 2,
    expectedPortraitRevision: 1,
    idempotencyKey: randomUUID(),
  });
  await ada.download(`GET ${copied}/thumbnail`);

  await phase("A new owner sees it");
  const bob = await actor("bob", player);
  await ada.command(`POST /characters/${copy.characterId}/ownership-transfer`, {
    toUserId: bob.actorId,
    expectedRevision: 2,
  });
  await ada.status(`GET ${copied}/${second.portrait!.fileId}`, 404);
  await bob.download(`GET ${copied}/${second.portrait!.fileId}`);
});

scenario(
  "character images: an item's art",
  async ({ actor, phase, png }) => {
    const ada = await actor("ada", ["systems:read", "systems:write", ...player]);
    const document = derivedTemplateDocument();

    await phase("A template with a picture");
    const {
      system: { systemId },
    } = await ada.command<{ system: { systemId: string } }>("POST /systems", { name: "Painted swords" }, 201);
    const saved = await ada.json<{ draft: Revision }>(`PUT /systems/${systemId}/draft`, {
      document,
      expectedRevision: 1,
    });
    const painted = await ada.command<ItemArt>(`PUT /systems/${systemId}/templates/sword/image`, {
      description: "A longsword",
      contentType: "image/png",
      dataBase64: await png("#8899aa"),
      expectedRevision: saved.draft.revision,
    });
    const { versionId } = await ada.command<{ versionId: string }>(
      `POST /systems/${systemId}/publish`,
      { expectedRevision: painted.revision, semanticVersion: "1.0.0" },
      201,
    );
    const hero = await ada.command<Created>(
      "POST /characters",
      { name: "Iona", systemVersionId: versionId, entityDefinitionId: "character" },
      201,
    );
    const path = `/characters/${hero.characterId}` as const;

    await phase("The item starts with its template's picture");
    const [swordId, ropeId] = [randomUUID(), randomUUID()];
    let { revision } = await ada.command<Revision>(`POST ${path}/entries`, {
      entryId: swordId,
      slotId: "inventory",
      templateId: "sword",
      expectedRevision: 1,
    });
    ({ revision } = await ada.command<Revision>(`POST ${path}/entries`, {
      entryId: ropeId,
      slotId: "inventory",
      templateId: null,
      source: { kind: "personal" },
      values: { name: "Rope" },
      expectedRevision: revision,
    }));
    const art = `${path}/entries/${swordId}/image` as const;
    const rope = `${path}/entries/${ropeId}/image` as const;
    expect(await ada.json(`GET ${art}`)).toEqual({ revision: 0, image: painted.image });
    expect(await ada.json(`GET ${rope}`)).toEqual({ revision: 0, image: null });
    expect(sha256((await ada.download(`GET ${art}/${painted.image!.fileId}`)).bytes)).toBe(
      painted.image!.checksum,
    );
    await ada.download(`GET ${art}/thumbnail`);
    await ada.status(`GET ${rope}/thumbnail`, 404);
    await ada.status(`GET ${path}/entries/${randomUUID()}/image`, 404);

    await phase("A picture of one's own");
    const revisions = { expectedCharacterRevision: revision, expectedImageRevision: 0 };
    const upload = {
      ...revisions,
      description: "The old blade",
      contentType: "image/png",
      dataBase64: await png("#112233"),
      idempotencyKey: randomUUID(),
    };
    const own = await ada.json<ItemArt>(`PUT ${art}`, upload);
    expect(own).toMatchObject({ revision: 1, image: { description: "The old blade" } });
    expect(await ada.json(`PUT ${art}`, upload)).toEqual(own);
    await ada.status(`PUT ${art}`, 409, { ...upload, idempotencyKey: randomUUID() });
    await ada.status(`GET ${art}/${painted.image!.fileId}`, 404);
    await ada.command(`PUT ${rope}`, {
      ...revisions,
      description: "Rope",
      contentType: "image/png",
      dataBase64: await png("#665544"),
    });

    await phase("Copies keep it");
    const copy = await ada.command<Created>(`POST ${path}/duplicate`, {}, 201);
    const copied = `/characters/${copy.characterId}/entries/${swordId}/image` as const;
    expect(await ada.json(`GET ${copied}`)).toEqual({ revision: 1, image: own.image });

    await phase("Removing it leaves no picture");
    const removed = await ada.command<ItemArt>(`DELETE ${art}`, { ...revisions, expectedImageRevision: 1 });
    expect(removed).toEqual({ revision: 2, image: null });
    expect(await ada.json(`GET ${art}`)).toEqual(removed);
    expect(sha256((await ada.download(`GET ${copied}/${own.image!.fileId}`)).bytes)).toBe(
      own.image!.checksum,
    );

    await phase("The picture goes with the item");
    ({ revision } = await ada.command<Revision>(`DELETE ${path}/entries/${ropeId}`, {
      expectedRevision: revision,
    }));
    await ada.status(`GET ${rope}`, 404);
    await ada.status(`PUT ${rope}`, 404, {
      ...upload,
      expectedCharacterRevision: revision,
      idempotencyKey: randomUUID(),
    });
  },
  { usesFixture: false },
);
