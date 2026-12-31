import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, savedDraft } from "../support/builder.ts";
import { picture } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// Making what characters carry and learn: items with attributes, actions and
// pictures, and the places on a sheet where they stand.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes a spell with a place, a picture and a text", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, row } = builder;
      await builder.open(await draftOf(page), "attributes");
      await builder.addKind("Hero");
      await builder.go("Items");
      await expect(page.getByText("What can characters carry or learn?")).toBeVisible();
      await button("Item").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Warm light");
      await dialog.getByRole("combobox", { name: "Kind" }).selectOption("Spell");
      await expect(
        dialog.getByRole("checkbox", { name: "Add the place “Spells” to the sheet" }),
      ).toBeChecked();
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(field("Name")).toHaveValue("Warm light");
      await field("Description").fill("A small light that also warms the hands.");

      await button("Attribute").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Hours");
      await dialog.getByRole("combobox", { name: "Kind" }).selectOption("Whole number");
      await dialog.getByRole("button", { name: "Add" }).click();
      await field("Starts at").fill("2");
      await row("Hours").click();

      await button("Add a picture").click();
      await dialog.getByLabel("Picture from this device").setInputFiles(await picture(page, 80, 80));
      await dialog.getByRole("textbox", { name: "What the picture shows" }).fill("A light over snow");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toBeHidden();
      await expect(button("Change picture")).toBeVisible();
      await expectDrawnWell(page);

      await button("Action").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Look around");
      await dialog.getByRole("combobox", { name: "What it does" }).selectOption("Shows a text");
      await dialog.getByRole("button", { name: "Add" }).click();
      await field("What it says").fill("You see as far as a stone's throw.");
      await expect(page.getByRole("checkbox", { name: "Only shows its text" })).toBeChecked();
      await expectDrawnWell(page);
      await builder.saved();

      const sheet = width < 1024 ? page.getByRole("main") : builder.preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      await sheet.getByRole("button", { name: "Add to Spells" }).click();
      await dialog.getByRole("button", { name: /Warm light/ }).click();
      await expect(dialog.getByRole("textbox", { name: "Hours" })).toHaveValue("2");
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      const spells = sheet.getByRole("list", { name: "Spells" });
      await expect(spells).toContainText("Hours 2");
      await spells.getByRole("button", { name: "Look around" }).click();
      const result = page.getByRole("region", { name: "Result of Warm light: Look around" });
      await expect(result).toContainText("You see as far as a stone's throw.");
      await expectDrawnWell(page);
    });
  });
}

test("an item rolls like another, until it gets formulas of its own", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, select } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "items/rope");
  await button("Action").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Swing it");
  await dialog.getByRole("combobox", { name: "What it does" }).selectOption("Rolls like another item");
  await dialog.getByRole("combobox", { name: "Like" }).selectOption("Ash spear: Damage");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("The same formulas as Ash spear")).toBeVisible();
  await expect(page.getByText("The roll: 3d1")).toBeVisible();
  await button("Give this one its own").click();
  await expect(page.getByText("The same formulas as Ash spear")).toBeHidden();
  await field("How many").fill("4");
  await field("How many").press("Enter");
  await expect(page.getByText("The roll: 4d1")).toBeVisible();
  await page.getByRole("link", { name: "Back to Rope" }).click();
  await select("Kind").selectOption("Effect");
  await expect(page.getByText("No sheet has a place for it")).toBeVisible();
  await button("Add the place “Effects”").click();
  await expect(page.getByText("No sheet has a place for it")).toBeHidden();
  await builder.saved();
  const saved = await savedDraft(page, systemId);
  expect(saved.slots.map(({ label, accepts }) => [label, accepts])).toEqual([
    ["Gear", ["item"]],
    ["Effects", ["effect"]],
  ]);
  const roll = (id: string) => saved.expressions.find((one) => one.id === id)?.source;
  expect(roll("spear_damage_roll")).toContain("dice(3, 1)");
});

test("items are found, places limited, and both deleted and brought back", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, preview } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "items");
  const items = page.getByRole("list", { name: "Items", exact: true });
  await page.getByRole("searchbox", { name: "Find" }).fill("snow");
  await expect(items.getByRole("listitem")).toHaveCount(1);
  await items.getByRole("link", { name: /Snow shoes/ }).click();
  await button("Delete").click();
  await expect(items).toBeVisible();
  await expect(items.getByRole("link", { name: /Snow shoes/ })).toHaveCount(0);
  await button("Undo").click();
  await expect(items.getByRole("link", { name: /Snow shoes/ })).toBeVisible();

  await page.getByRole("list", { name: "Places for items" }).getByRole("link", { name: /Gear/ }).click();
  await field("How many").fill("1");
  await field("How many").press("Enter");
  await expect(preview.getByRole("button", { name: "Add to Gear" })).toBeVisible();
  await button("Delete").click();
  // The rolls of the items read attributes of whoever has them, and now nobody can.
  await button("1 problem").click();
  await expect(dialog).toContainText("no sheet has a place for this kind of item");
  await page.keyboard.press("Escape");
  await expect(preview).toContainText("The preview is from before the last changes");
  await button("Undo").click();
  await expect(button("1 problem")).toBeHidden();
  await expect(preview.getByRole("button", { name: "Add to Gear" })).toBeVisible();
  await builder.saved();
  const { slots } = await savedDraft(page, systemId);
  expect(slots).toMatchObject([{ id: "gear", maxEntries: 1 }]);
});
