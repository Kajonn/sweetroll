import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, newestSystem } from "../support/builder.ts";
import { picture, publish, publishNext, trailCharacter } from "../support/data.ts";
import { press, tabTo } from "../support/keyboard.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// Extensions: items that someone adds to a system without a new version of it.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes an extension and plays a character with it", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, select } = builder;
      await publish(page, trailDocument);
      const systemId = await newestSystem(page);
      await page.goto(`/systems/${systemId}/extensions`);
      await button("Extension").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Frost pack");
      await dialog.getByRole("button", { name: "Create" }).click();
      await expect(page.getByRole("heading", { name: "Frost pack", level: 1 })).toBeVisible();
      await field("What it is for").fill("Tools for the high passes.");
      await expect(select("Made for version")).toHaveValue(/./);
      await expectDrawnWell(page);

      await builder.go("Items");
      await expect(page.getByRole("heading", { name: "Places for items" })).toBeHidden();
      await button("Item").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Snow saw");
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(field("Name")).toHaveValue("Snow saw");
      await button("Add a picture").click();
      await dialog.getByLabel("Picture from this device").setInputFiles(await picture(page, 80, 80));
      await dialog.getByRole("textbox", { name: "What the picture shows" }).fill("A saw in the snow");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(button("Change picture")).toBeVisible();
      await expect(page.getByRole("img", { name: "A saw in the snow" })).toBeVisible();

      // The items of the system lend their rolls.
      await button("Action").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Chop");
      await dialog.getByRole("combobox", { name: "What it does" }).selectOption("Rolls like another item");
      await dialog.getByRole("combobox", { name: "Like" }).selectOption("Ash spear: Strike");
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(page.getByRole("heading", { name: "Chop" })).toBeVisible();
      await expect(page.getByText("The roll:")).toContainText("Might");
      await expect(page.getByRole("heading", { name: "Outcomes" })).toBeHidden();
      await expectDrawnWell(page);
      await builder.saved();

      // The preview is the sheet of the system with the new item in it.
      const sheet = width < 1024 ? page.getByRole("main") : builder.preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      await sheet.getByRole("button", { name: "Add to Gear" }).click();
      await expect(dialog.getByRole("button", { name: /Rope/ })).toBeVisible();
      await expect(dialog.getByRole("heading", { name: "Frost pack" })).toBeVisible();
      await dialog.getByRole("button", { name: /Snow saw/ }).click();
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await sheet
        .getByRole("list", { name: "Gear" })
        .getByRole("button", { name: "Chop", exact: true })
        .click();
      await expect(page.getByRole("region", { name: "Result of Snow saw: Chop" })).toBeVisible();
      await expectDrawnWell(page);
      if (width < 1024) await page.goBack();

      await button("Publish").click();
      await dialog.getByRole("button", { name: "Publish" }).click();
      await expect(dialog.getByText("Version 1.0.0 is published")).toBeVisible();
      await dialog.getByRole("link", { name: "Make a character with it" }).click();
      await page.getByRole("textbox", { name: "Name" }).fill("Rowan");
      await page.getByRole("checkbox", { name: /Frost pack/ }).click();
      await page.getByRole("button", { name: "Create" }).click();
      await page.getByRole("button", { name: "Add to Gear" }).click();
      await dialog.getByRole("button", { name: /Snow saw/ }).click();
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      const gear = page.getByRole("list", { name: "Gear" });
      await expect(gear.locator("img")).toBeVisible();
      await gear.getByRole("button", { name: "Snow saw" }).click();
      await expect(dialog.getByRole("img", { name: "A saw in the snow" })).toBeVisible();
      await page.keyboard.press("Escape");
      await gear.getByRole("button", { name: "Chop", exact: true }).click();
      await expect(page.getByRole("region", { name: "Result of Snow saw: Chop" })).toBeVisible();
      await expectDrawnWell(page);
    });
  });
}

test("an extension is made, published and withdrawn with the keyboard alone", async ({ context }) => {
  const page = await signedIn(context, someone());
  const { button, dialog, field } = builderOf(page);
  await publish(page, trailDocument);
  await page.goto(`/systems/${await newestSystem(page)}/extensions`);
  await press(button("Extension"));
  await expect(dialog.getByRole("textbox", { name: "Name" })).toBeFocused();
  await page.keyboard.type("Keyboard pack");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Keyboard pack", level: 1 })).toBeVisible();
  const parts = page.getByRole("navigation", { name: "Parts of the extension" });
  await press(parts.getByRole("link", { name: "Items" }).filter({ visible: true }));
  await press(button("Item"));
  await page.keyboard.type("Lamp");
  await page.keyboard.press("Enter");
  await expect(field("Name")).toHaveValue("Lamp");
  await tabTo(field("Description"));
  await page.keyboard.type("Burns for a night.");
  await press(button("Publish"));
  await press(dialog.getByRole("button", { name: "Publish" }));
  await expect(dialog.getByText("Version 1.0.0 is published")).toBeVisible();
  await press(dialog.getByRole("button", { name: "Done" }));
  await press(button("More for Keyboard pack"));
  await press(button("Versions"), "Space");
  await expect(page.getByRole("heading", { name: "Versions", level: 1 })).toBeVisible();
  await expectDrawnWell(page);
  await press(button("More for version 1.0.0"));
  await press(button("Withdraw"));
  await press(dialog.getByRole("button", { name: "Withdraw" }));
  await expect(page.getByText("Withdrawn")).toBeVisible();
});

test("an extension follows its system to another version, and can be put away", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, select } = builder;
  const characterId = await trailCharacter(page);
  // The next version does not know Might any more under this name.
  const next = JSON.parse(
    JSON.stringify(trailDocument).replaceAll("fields.might", "fields.brawn").replaceAll('"might"', '"brawn"'),
  ) as SystemDocumentV1;
  const { systemId } = await publishNext(page, characterId, next, { version: "2.0.0", notes: "Brawn" });
  await page.goto(`/systems/${systemId}/extensions`);
  await button("Extension").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Old ways");
  await dialog.getByRole("combobox", { name: "Made for version" }).selectOption("1.0.0");
  await dialog.getByRole("button", { name: "Create" }).click();
  await builder.go("Items");
  await button("Item").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Club");
  await dialog.getByRole("button", { name: "Add" }).click();
  await button("Action").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Swing");
  await dialog.getByRole("combobox", { name: "Add an attribute" }).selectOption("Might");
  await dialog.getByRole("button", { name: "Add" }).click();
  await builder.saved();
  await expect(button("1 problem")).toBeHidden();

  await builder.go("Basics");
  await select("Made for version").selectOption("2.0.0");
  await button("1 problem").click();
  await expect(dialog).toContainText("Club: Swing");
  await dialog.getByRole("link", { name: /Club: Swing/ }).click();
  await expect(page.getByRole("heading", { name: "Swing" })).toBeVisible();
  await expectDrawnWell(page);
  await button("Undo").click();
  await expect(button("1 problem")).toBeHidden();
  await builder.go("Basics");
  await expect(select("Made for version").locator("option:checked")).toHaveText("1.0.0");

  await button("More for Old ways").click();
  await button("Archive").click();
  await expect(page.getByText("Old ways is archived")).toBeVisible();
  await expect(button("Publish")).toBeHidden();
  await button("Undo").last().click();
  await expect(button("Publish")).toBeVisible();
  await button("More for Old ways").click();
  await button("Delete").click();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("There are no extensions yet")).toBeVisible();
});
