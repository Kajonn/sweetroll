import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api } from "../support/data.ts";
import { keptBy } from "../support/kept.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, campaignItem, characterIn, join } from "../support/table.ts";

// What a campaign gives to a sheet, on a device that has no connection for a while.

test.use({ serviceWorkers: "allow" });

const key = () => ({ idempotencyKey: crypto.randomUUID() });
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const archive = (gm: Page, campaignId: string, templateId: string) =>
  api(gm, "POST", `/campaigns/${campaignId}/item-templates/${templateId}/archive`, {
    expectedTemplateRevision: 1,
    ...key(),
  });

test("items that are taken without a connection arrive later, and one that is gone by then asks", async ({
  context,
  device,
}) => {
  const gm = await signedIn(context, someone());
  const phone = await device({ serviceWorkers: "allow" });
  const mika = await signedIn(phone, someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  await campaignItem(gm, id, "Old lantern");
  const iron = await campaignItem(gm, id, "Iron key");
  await campaignItem(gm, id, "Glass eye");
  const rowan = await characterIn(mika, id, "Rowan");
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await mika.evaluate(async () => void (await navigator.serviceWorker.ready));
  await mika.reload();
  await sheet.button("Add to Gear").click();
  await expect(sheet.dialog.getByRole("button", { name: /^Old lantern/ })).toBeVisible();
  await mika.keyboard.press("Escape");

  await phone.setOffline(true);
  await expect(mika.getByText("You are offline")).toBeVisible();
  for (const name of ["Old lantern", "Iron key"]) {
    await sheet.button("Add to Gear").click();
    await sheet.dialog.getByRole("button", { name }).click();
    await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(row(mika, name)).toBeVisible();
  }
  await expect(sheet.status).toHaveText("Changes pending");
  await archive(gm, id, iron);

  // What was taken is still there after the page was closed. The rest of the campaign's items is not kept.
  await mika.reload();
  await expect(row(mika, "Old lantern")).toBeVisible();
  await expect(row(mika, "Iron key")).toBeVisible();
  expect(await keptBy(mika)).toContain("Old lantern");
  expect(await keptBy(mika)).not.toContain("Glass eye");
  await sheet.button("Add to Gear").click();
  await expect(sheet.dialog.getByRole("button", { name: /^Something of your own/ })).toBeVisible();
  await expect(sheet.dialog.getByRole("button", { name: "Glass eye" })).toBeHidden();
  await expectDrawnWell(mika);
  await mika.keyboard.press("Escape");

  await phone.setOffline(false);
  await expect(sheet.dialog.getByRole("heading")).toHaveText("Iron key could not be added");
  await expectDrawnWell(mika);
  await sheet.dialog.getByRole("button", { name: "Forget it" }).click();
  await sheet.saved();
  await mika.reload();
  await sheet.saved();
  await expect(row(mika, "Old lantern")).toBeVisible();
  await expect(mika.getByText("Iron key")).toBeHidden();
});

test("an item stays on the sheet that has it when its player may not see it any more", async ({
  context,
  device,
}) => {
  const gm = await signedIn(context, someone());
  const phone = await device({ serviceWorkers: "allow" });
  const mika = await signedIn(phone, someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  const lantern = await campaignItem(gm, id, "Old lantern");
  const rowan = await characterIn(mika, id, "Rowan");
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await sheet.button("Add to Gear").click();
  await sheet.dialog.getByRole("button", { name: /^Old lantern/ }).click();
  await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(mika, "Old lantern")).toBeVisible();
  await sheet.saved();
  await mika.evaluate(async () => void (await navigator.serviceWorker.ready));
  await mika.reload();
  await sheet.saved();

  await phone.setOffline(true);
  await gm.goto(`/campaigns/${id}/items/${lantern}`);
  await gm.getByRole("button", { name: "Edit" }).click();
  await gm.getByRole("combobox", { name: "Who sees it" }).selectOption("GM only");
  await gm.getByRole("button", { name: "Save", exact: true }).click();
  await expect(gm.getByText("Item · GM only")).toBeVisible();
  await mika.reload();
  await expect(row(mika, "Old lantern")).toBeVisible();
  await sheet.less("Health").click();
  await sheet.shows("Health", "11/12");

  await phone.setOffline(false);
  await sheet.saved();
  await sheet.shows("Health", "11/12");
  await expect(row(mika, "Old lantern")).toBeVisible();
  await sheet.button("Add to Gear").click();
  await expect(sheet.dialog.getByRole("button", { name: /^Something of your own/ })).toBeVisible();
  await expect(sheet.dialog.getByRole("button", { name: "Old lantern" })).toBeHidden();
});
