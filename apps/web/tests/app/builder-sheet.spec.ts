import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, savedDraft } from "../support/builder.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// What stands where on the sheet of a character.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone puts a sheet in order", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, row, select } = builder;
      const systemId = await draftOf(page, { document: trailDocument });
      await builder.open(systemId, "sheet");
      const parts = page.getByRole("navigation", { name: "Parts of the system" });
      const here = parts.getByRole("link", { name: "Sheet", exact: true }).filter({ visible: true });
      await expect(here).toBeInViewport({ ratio: 1 });

      await button("Section of Story").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Winter");
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(field("Name")).toHaveValue("Winter");
      await select("Show it").selectOption("Only with Frozen");
      await select("Add to the section").selectOption("A heading");
      await field("What it says").fill("Keep warm");
      await expectDrawnWell(page);

      const sections = page.getByRole("list", { name: "Sections of Story" });
      const names = () => sections.getByRole("button", { name: /^(Speech|Notes|Winter)/ }).allTextContents();
      await row("Winter").click();
      const handle = page.getByRole("button", { name: /^Move Winter/ });
      await handle.press("ArrowUp");
      await handle.press("ArrowUp");
      await expect(handle).toBeFocused();
      expect((await names())[0]).toMatch(/^Winter/);

      await select("Put them in").selectOption("Story: Notes");
      await button("Put Home on the sheet").click();
      await expect(page.getByRole("heading", { name: "Not on the sheet" })).toBeHidden();
      await expectDrawnWell(page);
      await builder.saved();

      const sheet = width < 1024 ? page.getByRole("main") : builder.preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      const story = () => sheet.getByRole("combobox", { name: "Sheet" }).selectOption("Story");
      await story();
      await expect(sheet.getByText("Home", { exact: true })).toBeVisible();
      await expect(sheet.getByText("Keep warm")).toBeHidden();
      await sheet.getByRole("combobox", { name: "Sheet" }).selectOption("Hero");
      await sheet.getByRole("checkbox", { name: "Frozen" }).click();
      await story();
      await expect(sheet.getByText("Keep warm")).toBeVisible();
      const saved = await savedDraft(page, systemId);
      expect(saved.sheets[1]?.sections.map(({ label }) => label)).toEqual(["Winter", "Speech", "Notes"]);
    });
  });
}

test("things move between sections, and a sheet is made and deleted", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, row, select, preview } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "sheet");
  await page.getByRole("list", { name: "Sections of Hero" }).getByRole("button", { name: /^Hero/ }).click();
  await row("Grace").click();
  await select("Section").selectOption("Story: Notes");
  await expect(row("Grace")).toHaveCount(0);
  await row("Frozen").click();
  await button("Take it off the sheet").click();
  await expect(preview.getByRole("checkbox", { name: "Frozen" })).toBeHidden();
  await expect(button("Put Frozen on the sheet")).toBeVisible();

  await button("Another sheet").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Camp");
  await dialog.getByRole("button", { name: "Add" }).click();
  const camp = page.getByRole("region", { name: "Sheet Camp" });
  await expect(camp).toBeVisible();
  await button("More for Camp").click();
  await page.getByRole("button", { name: "Name and characters" }).filter({ visible: true }).click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Night camp");
  await dialog.getByRole("button", { name: "Done" }).click();
  await button("More for Night camp").click();
  await page.getByRole("button", { name: "Move up" }).filter({ visible: true }).click();
  await button("More for Story").click();
  await page.getByRole("button", { name: "Delete", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("region", { name: "Sheet Story" })).toHaveCount(0);
  await builder.saved();
  const { sheets } = await savedDraft(page, systemId);
  expect(sheets.map(({ label }) => label)).toEqual(["Hero", "Night camp"]);
  await button("Undo").click();
  await expect(page.getByRole("region", { name: "Sheet Story" })).toBeVisible();
});
