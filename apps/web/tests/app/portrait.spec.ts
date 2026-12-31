import { expect, signedIn, someone, test } from "../support/app.ts";
import { api, picture } from "../support/data.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, characterIn, join } from "../support/table.ts";

// The picture of a character on its way: sent again when nobody knows whether it
// came, seen by the table and by nobody else, and there without a connection.

test.use({ serviceWorkers: "allow" });

test("a picture can be sent again, and goes with the sheet", async ({ context, device }) => {
  const gm = await signedIn(await device(), someone());
  const stranger = await signedIn(await device(), someone());
  const page = await signedIn(context, someone());
  const table = await campaign(gm);
  await join(gm, page, table);
  const id = await characterIn(page, table, "Rowan");
  const sheet = sheetOf(page);
  const face = page.getByRole("img", { name: "Rowan at the ferry" });
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active !== null);

  await sheet.open(id, "/manage");
  await sheet.button("Add a picture").click();
  await sheet.dialog.getByLabel("Picture from this device").setInputFiles(await picture(page, 60, 40));
  await sheet.dialog.getByRole("textbox").fill("Rowan at the ferry");
  let tries = 0;
  await page.route(`**/characters/${id}/portrait`, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    tries += 1;
    if (tries > 1) return route.continue();
    expect((await route.fetch()).status()).toBe(200);
    await route.abort();
  });
  const save = sheet.dialog.getByRole("button", { name: "Save" });
  await save.click();
  await expect(sheet.dialog.getByRole("alert")).toBeVisible();
  await save.click();
  await expect(sheet.dialog).toBeHidden();
  await expect(face.first()).toBeVisible();
  expect(tries).toBe(2);
  const path = `/characters/${id}/portrait`;
  const { portrait } = await api<{ portrait: { fileId: string } }>(page, "GET", path);

  await gm.goto(`/characters/${id}`);
  await expect(gm.getByRole("img", { name: "Rowan at the ferry" })).toBeVisible();
  const asked = await stranger.request.get(`/api/v1${path}/${portrait.fileId}`);
  expect(asked.status()).toBe(404);

  await sheet.open(id);
  await expect(face).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(sheet.button("Test Might")).toBeVisible();
  await expect(face).toBeVisible();
  await sheet.less("Health").click();
  await expect(sheet.status).toHaveText("Changes pending");
  await context.setOffline(false);
  await sheet.saved();
});
