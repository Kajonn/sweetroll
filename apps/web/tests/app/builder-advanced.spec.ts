import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, savedDraft } from "../support/builder.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// Checks, tables and the list of all formulas.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone adds a check that reads a table", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, select, row } = builder;
      const systemId = await draftOf(page, { document: trailDocument });
      await builder.open(systemId, "advanced");
      await button("Table").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Ranks");
      await dialog
        .getByRole("combobox", { name: "What it is for" })
        .selectOption("Values that formulas look up");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Add" }).click();
      await button("Column").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Least might");
      await dialog.getByRole("button", { name: "Add" }).click();
      await row("First").click();
      await field("Least might").fill("5");
      await button("Row").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Second");
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(field("Number")).toHaveValue("2");
      await field("Least might").fill("7");
      await row("Least might").click();
      await field("Name in formulas").fill("needs");
      await field("Name in formulas").press("Enter");
      await expect(row("Needs")).toBeVisible();
      await expectDrawnWell(page);

      await page.getByRole("link", { name: "Back to Advanced" }).click();
      await button("Check").click();
      await dialog.getByRole("button", { name: "Add" }).click();
      const says = dialog.getByRole("textbox", { name: "What players read" });
      await expect(says).toHaveAccessibleDescription("Say what players read.");
      await says.fill("Too weak for the first rank.");
      await dialog.getByRole("button", { name: "Add" }).click();
      const formula = field("All is well when");
      await formula.fill('fields.might >= lookup("ranks", 1, "need")');
      await expect(formula).toHaveAccessibleDescription(/need/);
      await formula.fill('fields.might >= lookup("ranks", 1, "needs")');
      await select("Players read it at").selectOption("Might");
      await select("How serious it is").selectOption("A mistake to put right");
      await expectDrawnWell(page);
      await builder.saved();

      const sheet = width < 1024 ? page.getByRole("main") : builder.preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      await expect(sheet.getByText("Too weak for the first rank.")).toBeVisible();
      await expectDrawnWell(page);
      const { validations, referenceData } = await savedDraft(page, systemId);
      expect(validations.at(-1)).toMatchObject({
        severity: "error",
        targetId: "might",
        targetEntityId: "hero",
      });
      expect(referenceData.at(-1)).toMatchObject({
        keyColumn: "number",
        records: [{ values: { number: 1, needs: 5 } }, { values: { number: 2, needs: 7 } }],
      });
    });
  });
}

test("characters are ready to play, and formulas lead to where they are used", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, select, row, preview } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "advanced");
  await button("Table").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Known heroes");
  await dialog.getByRole("combobox", { name: "What it is for" }).selectOption("Ready-made characters");
  await dialog.getByRole("button", { name: "Add" }).click();
  await select("Add an attribute").selectOption("Might");
  await select("Add an attribute").selectOption("Calling");
  await row("First").click();
  await field("Name").last().fill("Old Bram");
  await field("Might").fill("6");
  await select("Calling").selectOption("Scout");
  await expect(row("Old Bram")).toContainText("Might 6, Calling Scout");
  await builder.saved();
  const { entities, referenceData } = await savedDraft(page, systemId);
  expect(entities[0]?.presetsFrom).toBe("known_heroes");
  expect(referenceData.at(-1)?.records).toEqual([
    { id: "first", label: "Old Bram", values: { might: 6, calling: "scout" } },
  ]);
  await preview.getByRole("combobox", { name: "Start as" }).selectOption("Old Bram");
  await expect(preview.getByRole("button", { name: "Might 6 Change" })).toBeVisible();
  await button("Delete the table").click();
  await expect(dialog).toContainText("Hero will have to do without it.");
  await dialog.getByRole("button", { name: "Delete the table" }).click();
  await expect(page.getByRole("list", { name: "Tables" })).not.toContainText("Known heroes");

  await page.getByText("All 8 formulas").click();
  const formulas = page.getByRole("list", { name: "Formulas" });
  await expectDrawnWell(page);
  await expect(formulas).toContainText("2d1 + Might + Bonus + 1 if Edge");
  await formulas.getByRole("link", { name: /^Hero: Guard/ }).click();
  await expect(page).toHaveURL(/attributes\?at=hero\.guard$/);
  await expect(field("Formula")).toHaveValue("10 + fields.grace");
});
