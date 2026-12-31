import { randomUUID } from "node:crypto";

import sharp from "sharp";
import { expect } from "vitest";

import { openTable, tableScopes } from "./campaign.js";
import { either, roleDenied, scenario } from "./runner.js";

/** The pictures of a campaign, for its scenes, through public API v1. Only GMs see the originals. */
type Image = { fileId: string; campaignId: string; name: string; mediaType: string; sizeBytes: number; width: number; height: number; checksum: string; revision: number };
type Page = { images: Image[]; nextCursor: string | null };
const key = () => ({ idempotencyKey: randomUUID() });

scenario("campaign images: upload, list, download and delete", async ({ actor, phase, png, versionId }) => {
  const gm = await actor("ada", tableScopes);
  const second = await actor("bob", tableScopes);
  const player = await actor("cara", tableScopes);
  const stranger = await actor("dan", tableScopes);
  const table = await openTable(gm, versionId, "River Keep");
  await table.join(second, "co_gm");
  await table.join(player);
  const images = `${table.path}/images` as const;
  const upload = async (name: string, color: string) => ({ name, contentType: "image/png", dataBase64: await png(color), ...key() });

  await phase("Upload");
  const request = await upload("Courtyard", "#335577");
  const yard = await gm.json<Image>(`POST ${images}`, request, 201);
  expect(yard).toMatchObject({ campaignId: table.campaignId, name: "Courtyard", mediaType: "image/png", width: 48, height: 32, revision: 1, checksum: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(await gm.json(`POST ${images}`, request, 201)).toEqual(yard);
  const crypt = await second.json<Image>(`POST ${images}`, await upload("Crypt", "#112233"), 201);
  await gm.status(`POST ${images}`, 422, { ...(await upload("Text", "#000000")), dataBase64: Buffer.from("plain text").toString("base64") });
  await player.status(`POST ${images}`, roleDenied, await upload("Mine", "#445566"));
  await stranger.status(`POST ${images}`, 404, await upload("Mine", "#445566"));

  await phase("List and download");
  const all = await second.json<Page>(`GET ${images}`);
  expect(all.images.map(({ name }) => name).sort()).toEqual(["Courtyard", "Crypt"]);
  const first = await gm.json<Page>(`GET ${images}?limit=1`);
  const next = await gm.json<Page>(`GET ${images}?limit=1&cursor=${first.nextCursor}`);
  expect([...first.images, ...next.images]).toEqual(all.images);
  await player.status(`GET ${images}`, roleDenied);
  await stranger.status(`GET ${images}`, 404);
  const original = await gm.download(`GET ${images}/${yard.fileId}/original`);
  expect(original.contentType).toContain("image/png");
  expect(original.bytes.length).toBe(yard.sizeBytes);
  expect((await sharp((await gm.download(`GET ${images}/${yard.fileId}/thumbnail`)).bytes).metadata()).format).toBe("webp");
  await player.status(`GET ${images}/${yard.fileId}/original`, roleDenied);
  await player.status(`GET ${images}/${yard.fileId}/thumbnail`, roleDenied);

  await phase("Delete");
  const other = await openTable(gm, versionId, "Salt Coast");
  await gm.status(`GET ${other.path}/images/${yard.fileId}/original`, 404);
  await gm.status(`DELETE ${other.path}/images/${yard.fileId}`, 404, { expectedRevision: 1, ...key() });
  await gm.status(`DELETE ${images}/${yard.fileId}`, 409, { expectedRevision: 2, ...key() });
  await player.status(`DELETE ${images}/${yard.fileId}`, roleDenied, { expectedRevision: 1, ...key() });
  const removing = { expectedRevision: 1, ...key() };
  await gm.status(`DELETE ${images}/${yard.fileId}`, 200, removing);
  // A retry of a deletion that went through is answered as before; the current app no longer finds the image.
  await gm.status(`DELETE ${images}/${yard.fileId}`, either(404, 200), removing);
  await gm.status(`GET ${images}/${yard.fileId}/original`, 404);
  expect((await gm.json<Page>(`GET ${images}`)).images.map(({ fileId }) => fileId)).toEqual([crypt.fileId]);
}, { targets: ["old", "next"] });
