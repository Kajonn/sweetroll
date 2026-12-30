import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, campaignWith, publish } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// The list of characters, and making a new one.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes characters and puts one away", async ({ context }) => {
      const page = await signedIn(context, someone());
      const row = (name: string) => page.getByRole("listitem").filter({ hasText: name });
      const choose = async (name: string, what: string) => {
        await page.getByRole("button", { name: `More for ${name}` }).click();
        await page.getByRole("button", { name: what, exact: true }).click();
      };
      const open = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Characters" });
      await expect(page.getByText("You have no characters yet")).toBeVisible();
      await expectDrawnWell(page);

      // The first one needs no system of one's own.
      await page.getByRole("link", { name: "New" }).click();
      await expect(page.getByRole("heading", { name: "Starter systems" })).toBeVisible();
      await expectDrawnWell(page);
      await page.getByRole("link", { name: "d20" }).click();
      const name = page.getByRole("textbox", { name: "Name" });
      await page.getByRole("button", { name: "Create" }).click();
      await expect(name).toHaveAccessibleDescription("Give it a name.");
      await expect(name).toBeFocused();
      await expectDrawnWell(page);
      await name.fill("Osric");
      await name.press("Enter");
      await expect(page.getByRole("heading", { name: "Osric" })).toBeVisible();
      // Back leads to the rules, and not to a form that was sent.
      await page.goBack();
      await expect(page.getByRole("searchbox", { name: "Find a system" })).toBeVisible();

      // Older rules stay on offer.
      const first = await publish(page, trailDocument);
      const { systemId } = await api<{ systemId: string }>(
        page,
        "GET",
        `/characters/creation-options?systemVersionId=${first}`,
      );
      const { draft } = await api<{ draft: { revision: number } }>(page, "GET", `/systems/${systemId}`);
      await api(page, "POST", `/systems/${systemId}/publish`, {
        expectedRevision: draft.revision,
        semanticVersion: "1.1.0",
        idempotencyKey: crypto.randomUUID(),
      });
      await page.goto("/characters/new");
      await page.getByRole("searchbox", { name: "Find a system" }).fill("winter");
      await expect(page.getByRole("link", { name: "d20" })).toBeHidden();
      await page.getByRole("link", { name: "Winter Trail" }).click();
      await page.getByRole("combobox", { name: "Version" }).selectOption("1.0.0");
      await expect(page.getByText("Winter Trail · Version 1.0.0")).toBeVisible();
      await name.fill("Rowan");
      await page.getByRole("button", { name: "Create" }).click();
      await expect(page.getByRole("heading", { name: "Rowan" })).toBeVisible();
      await campaignWith(page, page.url().split("/").at(-1) ?? "", "The Ninth Gate");

      await open.click();
      const table = page.getByRole("list", { name: "In campaigns" });
      await expect(table.getByRole("link", { name: "Rowan" })).toContainText("The Ninth Gate");
      await expect(page.getByRole("list", { name: "Not in a campaign" })).toContainText("Osric");
      await page.getByRole("searchbox", { name: "Find a character" }).fill("OS");
      await expect(row("Osric")).toBeVisible();
      await expect(row("Rowan")).toBeHidden();
      await page.getByRole("searchbox", { name: "Find a character" }).fill("");
      await expectDrawnWell(page);

      await choose("Osric", "Archive");
      await expect(page.getByRole("status").filter({ hasText: "Osric is archived" })).toBeVisible();
      await expect(row("Osric")).toBeHidden();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(row("Osric")).toBeVisible();
      await choose("Osric", "Archive");
      await expect(row("Osric")).toBeHidden();
      await page.getByRole("link", { name: "Show archived characters" }).click();
      await expect(page.getByRole("heading", { name: "Archived characters" })).toBeVisible();
      await expectDrawnWell(page);
      await choose("Osric", "Recover");
      await expect(page.getByText("Nothing is archived")).toBeVisible();
      await page.getByRole("link", { name: "Back to your characters" }).click();

      await choose("Osric", "Make a copy");
      await expect(row("Osric")).toHaveCount(2);
      await page.getByRole("link", { name: "Open the copy" }).click();
      await expect(page.getByRole("heading", { name: "Osric" })).toBeVisible();
    });
  });
}

test("someone finds their characters, and what waits, without a network", async ({ context }) => {
  const page = await signedIn(context, someone());
  const nav = page.getByRole("navigation", { name: "Main" });
  await page.getByRole("link", { name: "New" }).click();
  await page.getByRole("link", { name: "d20" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Osric");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: "Osric" })).toBeVisible();
  await nav.getByRole("link", { name: "Characters" }).click();
  await expect(page.getByRole("link", { name: "Osric" })).toBeVisible();
  await page.getByRole("link", { name: "Osric" }).click();
  await expect(page.getByRole("button", { name: "Health: 1 less" })).toBeVisible();

  await context.setOffline(true);
  await page.getByRole("button", { name: "Health: 1 less" }).click();
  await expect(page.getByText("Changes pending")).toBeVisible();
  await nav.getByRole("link", { name: "Characters" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Osric" })).toContainText("Not sent yet");

  // What needs a connection says so, and is not done behind the person's back later.
  await page.getByRole("button", { name: "More for Osric" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("There is no connection to the server.").first()).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "Osric" }).click();
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByRole("button", { name: "Health: 1 less" })).toBeEnabled();
});
