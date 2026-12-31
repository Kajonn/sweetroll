import { randomUUID } from "node:crypto";
import { crc32 } from "node:zlib";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { api, character, picture } from "../support/data.ts";

// What only shows on a server that runs as people use it: behind HTTPS, with a
// real scanner for pictures, and with the files that were built into it.

test("every file of the app is there, and only pages answer as a page", async ({ page }) => {
  const opened = await page.goto("/characters/new");
  expect(opened?.status()).toBe(200);
  expect(opened?.headers()["strict-transport-security"]).toContain("max-age=");
  await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();

  const answers = await page.evaluate(async () => {
    const ask = async (path: string) => {
      const answer = await fetch(path, { cache: "no-store" });
      return [answer.status, answer.headers.get("content-type")?.split(";")[0]];
    };
    const paths = [
      "/health/live",
      "/health/ready",
      "/api/v1/session",
      "/api/v1/nothing",
      "/assets/nothing.js",
    ];
    return Object.fromEntries(await Promise.all(paths.map(async (path) => [path, await ask(path)])));
  });
  expect(answers).toEqual({
    "/health/live": [200, "application/json"],
    "/health/ready": [200, "application/json"],
    "/api/v1/session": [200, "application/json"],
    "/api/v1/nothing": [404, "application/json"],
    "/assets/nothing.js": [404, "application/json"],
  });

  // The worker names every file with the hash of what has to be in it.
  const worker = await (await page.request.get("/sw.js")).text();
  const files = JSON.parse(/const FILES = ({.*?});/s.exec(worker)?.[1] ?? "{}") as Record<string, string>;
  expect(Object.keys(files).length).toBeGreaterThan(20);
  const wrong = await page.evaluate(async (files) => {
    const asked = Object.entries(files).map(async ([path, integrity]) => {
      const isRight = await fetch(path, { integrity, cache: "no-store" }).then(
        ({ ok }) => ok,
        () => false,
      );
      return isRight ? [] : [path];
    });
    return (await Promise.all(asked)).flat();
  }, files);
  expect(wrong).toEqual([]);
});

/** A harmless file that every scanner knows, packed as a ZIP: https://www.eicar.org */
const KNOWN_TO_SCANNERS = Buffer.from(
  [
    "UEsDBBQAAAAAAKpQZF08z1FoRAAAAEQAAAAJAAAAZWljYXIudHh0WDVPIVAlQEFQWzRcUFpYNTQoUF4pN0NDKTd9JEVJQ0FSLVNU",
    "QU5EQVJELUFOVElWSVJVUy1URVNULUZJTEUhJEgrSCpQSwECFAMUAAAAAACqUGRdPM9RaEQAAABEAAAACQAAAAAAAAAAAAAAgAEA",
    "AAAAZWljYXIudHh0UEsFBgAAAAABAAEANwAAAGsAAAAAAA==",
  ].join(""),
  "base64",
);

/** The picture with words in it that nobody sees, right after its first part, which has a fixed length. */
function withWords(png: Buffer, words: string): Buffer {
  const content = Buffer.from(`tEXtComment\0${words}`);
  const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(content.length - 4);
  check.writeUInt32BE(crc32(content));
  return Buffer.concat([png.subarray(0, 33), length, content, check, png.subarray(33)]);
}

test("a picture is scanned, and keeps nothing but the picture", async ({ context }) => {
  const page = await signedIn(context, someone());
  const id = await character(page);
  const path = `/characters/${id}/portrait`;
  const { revision } = await api<{ revision: number }>(page, "GET", `/characters/${id}`);
  const { buffer: drawn } = await picture(page, 48, 32);
  const upload = (data: Buffer) => ({
    description: "Rowan at dusk",
    contentType: "image/png",
    dataBase64: data.toString("base64"),
    expectedCharacterRevision: revision,
    expectedPortraitRevision: 0,
    idempotencyKey: randomUUID(),
  });

  const refused = await page.request.put(`/api/v1${path}`, {
    headers: { origin: new URL(page.url()).origin },
    data: upload(Buffer.concat([drawn, KNOWN_TO_SCANNERS])),
  });
  expect(refused.status()).toBe(422);
  expect(await refused.text()).toContain("safety scan");
  expect(await api(page, "GET", path)).toMatchObject({ portrait: null });

  const { portrait } = await api<{ portrait: { fileId: string } }>(
    page,
    "PUT",
    path,
    upload(withWords(drawn, "Private words")),
  );
  const kept = await page.request.get(`/api/v1${path}/${portrait.fileId}`);
  expect(kept.headers()["cache-control"]).toContain("no-store");
  const bytes = await kept.body();
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  expect(bytes.includes("Private words")).toBe(false);
});
