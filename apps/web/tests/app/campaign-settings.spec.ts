import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { extend, publishNext } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { campaign, characterIn, join } from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// What a campaign is called, the rules it is played with, and putting it away.

const rulesRow = (page: Page) => page.getByText(/^Now: Winter Trail/);

for (const width of WIDTHS)
  test(`a GM renames, exports and archives a campaign, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const mika = await signedIn(await device({ viewport }), someone());
    const id = await campaign(gm);
    await join(gm, mika, id);
    await mika.goto(`/campaigns/${id}`);

    await gm.goto(`/campaigns/${id}/prepare`);
    await gm.getByRole("link", { name: /^Settings/ }).click();
    await gm.getByRole("textbox", { name: "Name" }).fill("");
    await gm.getByRole("button", { name: "Save" }).click();
    await expect(gm.getByText("Give it a name.")).toBeVisible();
    await gm.getByRole("textbox", { name: "Name" }).fill("The Tenth Gate");
    await gm.getByRole("textbox", { name: "Description" }).fill("Bring a pencil.");
    await gm.getByRole("button", { name: "Save" }).click();
    await expect(gm.getByText("Saved", { exact: true })).toBeVisible();
    await expect(mika.getByRole("heading", { name: "The Tenth Gate" })).toBeVisible();
    await expect(mika.getByText("Bring a pencil.")).toBeVisible();
    await expectDrawnWell(gm);

    const saved = gm.waitForEvent("download");
    await gm.getByRole("button", { name: "Export" }).click();
    const file = await saved;
    expect(file.suggestedFilename()).toBe("The-Tenth-Gate.json");
    expect(JSON.parse(await readFile(await file.path(), "utf8"))).toMatchObject({
      campaign: { title: "The Tenth Gate" },
    });

    await gm.getByRole("button", { name: "Archive" }).click();
    await expectDrawnWell(gm);
    await gm.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
    await expect(gm.getByText("This campaign is archived")).toBeVisible();
    await expect(gm.getByRole("button", { name: "Save" })).toBeHidden();
    await expect(mika.getByText("This campaign is archived")).toBeVisible();
    await expect(mika.getByRole("link", { name: "New" }).first()).toBeHidden();
    await gm.getByRole("button", { name: "Recover" }).click();
    await expect(gm.getByRole("button", { name: "Save" })).toBeVisible();
    await expect(mika.getByRole("link", { name: "New" }).first()).toBeVisible();
  });

test("two GMs name the campaign at the same time", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const ilse = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, ilse, id, "co_gm");
  for (const page of [gm, ilse]) await page.goto(`/campaigns/${id}/settings`);
  await gm.getByRole("textbox", { name: "Name" }).fill("Nine");
  await ilse.getByRole("textbox", { name: "Name" }).fill("Ten");
  await ilse.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByRole("alert")).toContainText("It is called “Ten” now");
  await expectDrawnWell(gm);
  await gm.getByRole("button", { name: "Keep what I wrote" }).click();
  await gm.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByText("Saved", { exact: true })).toBeVisible();
  await expect(ilse.getByRole("textbox", { name: "Name" })).toHaveValue("Nine");
});

test("a campaign moves to newer rules with everyone in it, and back", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  const rowan = await characterIn(mika, id, "Rowan");
  const { systemId, versionId } = await publishNext(gm, rowan, trailDocument, {
    version: "1.1.0",
    notes: "Warmer clothes.",
  });
  await extend(gm, { systemId, versionId, name: "Deep Snow", item: "Snowshoes" });

  await gm.goto(`/campaigns/${id}/prepare`);
  await gm.getByRole("link", { name: /^Rules and extensions/ }).click();
  await expect(rulesRow(gm)).toHaveText("Now: Winter Trail 1.0.0");
  await expectDrawnWell(gm);
  await gm.getByRole("button", { name: /^Move to Winter Trail 1.1.0/ }).click();
  await expect(gm.getByRole("dialog")).toContainText("Warmer clothes.");
  await expect(gm.getByRole("dialog")).toContainText("Everyone fits these rules");
  await expectDrawnWell(gm);
  await gm.getByRole("button", { name: "Move to it" }).click();
  await expect(gm.getByText("The campaign has new rules")).toBeVisible();
  await expect(rulesRow(gm)).toHaveText("Now: Winter Trail 1.1.0");
  await gm.getByRole("button", { name: /^Add Deep Snow 1.0.0/ }).click();
  await gm.getByRole("button", { name: "Add it" }).click();
  await expect(rulesRow(gm)).toHaveText("Now: Winter Trail 1.1.0 · Deep Snow 1.0.0");

  await mika.goto(`/characters/${rowan}/manage`);
  await expect(mika.getByText("Winter Trail 1.1.0 · Deep Snow 1.0.0")).toBeVisible();

  await gm.getByRole("button", { name: /^Go back to the rules before/ }).click();
  await gm.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(rulesRow(gm)).toHaveText("Now: Winter Trail 1.1.0");
});
