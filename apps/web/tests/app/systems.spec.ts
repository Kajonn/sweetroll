import { readFile } from "node:fs/promises";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { publish } from "../support/data.ts";
import { press } from "../support/keyboard.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// The systems of a person: the list, their versions, who may use them.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone looks after their systems", async ({ context, device }) => {
      const page = await signedIn(context, someone());
      const row = (name: string) => page.getByRole("listitem").filter({ hasText: name });
      const choose = async (of: string, what: string) => {
        await page.getByRole("button", { name: `More for ${of}` }).click();
        await page.getByRole("button", { name: what, exact: true }).click();
      };
      const dialog = page.getByRole("dialog");
      await page.goto("/systems");
      await expect(page.getByText("You have no systems yet")).toBeVisible();
      await expectDrawnWell(page);
      const versionId = await publish(page, trailDocument);
      await page.reload();
      await expect(row("Winter Trail")).toContainText("Only you");
      await expectDrawnWell(page);

      // Sharing gives a link that others can use.
      await choose("Winter Trail", "Share");
      await dialog.getByRole("combobox", { name: "Who can use it" }).selectOption("Anyone with the link");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toBeHidden();
      await expect(row("Winter Trail")).toContainText("Anyone with the link");
      await choose("Winter Trail", "Share");
      const link = await dialog.getByRole("textbox", { name: "Link to make a character" }).inputValue();
      expect(link).toContain(`/characters/new?version=${versionId}`);
      const friend = await signedIn(await device(), someone());
      await friend.goto(link);
      await friend.getByRole("textbox", { name: "Name" }).fill("Rowan");
      await friend.getByRole("button", { name: "Create" }).click();
      await expect(friend.getByRole("heading", { name: "Rowan" })).toBeVisible();
      await page.keyboard.press("Escape");

      // What is used cannot be deleted, and says so.
      await choose("Winter Trail", "Delete");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Delete" }).click();
      await expect(dialog.getByRole("alert")).toBeVisible();
      await dialog.getByRole("button", { name: "Keep it" }).click();
      await choose("Winter Trail", "Archive");
      await expect(page.getByRole("status").filter({ hasText: "Winter Trail is archived" })).toBeVisible();
      await expect(page.getByText("You have no systems yet")).toBeVisible();
      await page.getByRole("link", { name: "Show archived systems" }).click();
      await choose("Winter Trail", "Recover");
      await expect(page.getByText("Nothing is archived")).toBeVisible();
      await page.getByRole("link", { name: "Back to your systems" }).click();
      await expect(row("Winter Trail")).toBeVisible();
    });

    test("someone reuses a version", async ({ context }) => {
      const page = await signedIn(context, someone());
      await publish(page, trailDocument);
      const choose = async (what: string) => {
        await page.getByRole("button", { name: "More for version 1.0.0" }).click();
        await page.getByRole("button", { name: what, exact: true }).click();
      };
      await page.goto("/systems");
      await page.getByRole("button", { name: "More for Winter Trail" }).click();
      await page.getByRole("button", { name: "Versions" }).click();
      await expect(page.getByRole("listitem").filter({ hasText: "Version 1.0.0" })).toBeVisible();
      await expectDrawnWell(page);

      const saved = page.waitForEvent("download");
      await choose("Export");
      const download = await saved;
      expect(download.suggestedFilename()).toBe("Winter-Trail-1-0-0.json");
      const file = await download.path();
      expect(JSON.parse(await readFile(file, "utf8"))).toHaveProperty("package");

      await choose("Withdraw");
      await expectDrawnWell(page);
      await page.getByRole("dialog").getByRole("button", { name: "Withdraw" }).click();
      await expect(page.getByText("Withdrawn")).toBeVisible();
      await page.getByRole("button", { name: "More for version 1.0.0" }).click();
      await expect(page.getByRole("button", { name: "Make a character on it" })).toBeHidden();
      await expect(page.getByRole("button", { name: "Withdraw" })).toBeHidden();
      await page.keyboard.press("Escape");

      // The file and the version both make a system of their own.
      await choose("Duplicate as a new system");
      await expect(page).toHaveURL(/\/systems\/[0-9a-f-]{36}$/);
      await page.goto("/systems/new");
      await expectDrawnWell(page);
      await page.getByLabel("Exported system").setInputFiles(file);
      await expect(page).toHaveURL(/\/systems\/[0-9a-f-]{36}$/);
      await page.goto("/systems");
      await expect(page.getByRole("link", { name: "Winter Trail" })).toHaveCount(3);
    });
  });
}

test("who shares a system finds its link right after, also when the list is slow", async ({ context }) => {
  const page = await signedIn(context, someone());
  await publish(page, trailDocument);
  await page.goto("/systems");
  const dialog = page.getByRole("dialog");
  const share = async () => {
    await page.getByRole("button", { name: "More for Winter Trail" }).click();
    await page.getByRole("button", { name: "Share", exact: true }).click();
  };
  await share();
  await dialog.getByRole("combobox", { name: "Who can use it" }).selectOption("Anyone with the link");
  await page.route(/\/api\/v1\/systems(\?.*)?$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await share();
  await expect(dialog.getByRole("textbox", { name: "Link to make a character" })).toBeVisible();
});

test("a file that is no export says what is wrong", async ({ context }) => {
  const page = await signedIn(context, someone());
  await page.goto("/systems/new");
  const buffer = Buffer.from('{"format":"something else"}');
  await page
    .getByLabel("Exported system")
    .setInputFiles({ name: "x.json", mimeType: "application/json", buffer });
  await expect(page.getByRole("alert")).toContainText("This is not a valid export.");
});

test("someone starts a system and an extension with the keyboard", async ({ context }) => {
  const page = await signedIn(context, someone());
  await publish(page, trailDocument);
  await page.goto("/systems");
  await press(page.getByRole("link", { name: "New" }));
  const name = page.getByRole("textbox", { name: "Name" });
  await press(page.getByRole("button", { name: "Create" }));
  await expect(name).toHaveAccessibleDescription("Give it a name.");
  await page.keyboard.type("Salt and Sail");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/systems\/[0-9a-f-]{36}$/);
  await page.goto("/systems");
  await expect(page.getByRole("link", { name: "Salt and Sail" })).toBeVisible();

  await press(page.getByRole("button", { name: "More for Salt and Sail" }));
  await press(page.getByRole("button", { name: "Extensions" }));
  await expect(page.getByText("Publish a version of the system first.")).toBeVisible();
  await page.goto("/systems");
  await press(page.getByRole("button", { name: "More for Winter Trail" }));
  await press(page.getByRole("button", { name: "Extensions" }));
  await expect(page.getByText("There are no extensions yet")).toBeVisible();
  await expectDrawnWell(page);
  await press(page.getByRole("button", { name: "Extension" }));
  await page.keyboard.type("Frost pack");
  await expectDrawnWell(page);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/systems\/[0-9a-f-]{36}\/extensions\/[0-9a-f-]{36}$/);
});
