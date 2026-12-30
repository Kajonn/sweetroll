import { readFile } from "node:fs/promises";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { campaignWith, extend, publishNext, trailCharacter } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import { trailDocument } from "../support/trail.ts";

// What someone does with a character between games: its name and picture, its
// history, its rules, a copy, a file and putting it away.

/** A picture of one color, as a file from someone's device. */
const picture = (page: import("@playwright/test").Page, width: number, height: number) =>
  page
    .evaluate(
      ([width, height]) => {
        const canvas = Object.assign(document.createElement("canvas"), { width, height });
        const pen = canvas.getContext("2d");
        if (pen === null) throw new Error("no canvas");
        pen.fillStyle = "#3a7";
        pen.fillRect(0, 0, width, height);
        return canvas.toDataURL("image/png").split(",")[1] ?? "";
      },
      [width, height] as const,
    )
    .then((data) => ({ name: "rowan.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") }));

const nextDocument: SystemDocumentV1 = {
  ...trailDocument,
  entities: trailDocument.entities.map((entity) => ({
    ...entity,
    fields: [
      ...entity.fields,
      {
        kind: "integer",
        id: "max_load",
        label: "Load",
        default: 4,
        min: 0,
        max: 9,
        step: 1,
        required: false,
      },
    ],
  })),
};

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone names, pictures, copies, saves and archives a character", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog } = sheet;
      const characterId = await trailCharacter(page);
      await sheet.open(characterId);
      const views = page.getByRole("navigation", { name: "Views" });
      await views.getByRole("link", { name: "Manage" }).click();
      await expect(button("Rename")).toBeVisible();
      await expectDrawnWell(page);

      await button("Rename").click();
      const name = dialog.getByRole("textbox", { name: "Name" });
      await expect(name).toBeFocused();
      await name.fill(" ");
      await name.press("Enter");
      await expect(name).toHaveAccessibleDescription("Give it a name.");
      await name.fill("Rowan the Elder");
      await name.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("heading", { name: "Rowan the Elder" })).toBeVisible();

      // A picture that is too large for the server is made smaller on the way.
      await button("Add a picture").click();
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog.getByLabel("Picture from this device")).toHaveAccessibleDescription(
        /Choose a picture\./,
      );
      await dialog
        .getByLabel("Picture from this device")
        .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("no picture") });
      await expect(dialog).toContainText("This file is not a picture that this browser can read.");
      await dialog.getByLabel("Picture from this device").setInputFiles(await picture(page, 5000, 60));
      await expect(dialog.getByRole("img")).toBeVisible();
      await dialog.getByRole("textbox", { name: "What the picture shows" }).fill("Rowan at the ferry");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toBeHidden();
      await button("Look at it").click();
      const whole = dialog.getByRole("img", { name: "Rowan at the ferry" });
      await expect(whole).toBeVisible();
      await expect.poll(() => whole.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(2048);
      await page.keyboard.press("Escape");
      await button("Change picture").click();
      await expect(dialog.getByRole("textbox")).toHaveValue("Rowan at the ferry");
      await dialog.getByRole("button", { name: "Remove the picture" }).click();
      await expect(dialog).toBeHidden();
      await expect(button("Add a picture")).toBeVisible();

      const saved = page.waitForEvent("download");
      await button("Export").click();
      const file = await saved;
      expect(file.suggestedFilename()).toBe("Rowan-the-Elder.json");
      const text = await readFile(await file.path(), "utf8");
      expect(JSON.parse(text)).toMatchObject({ schemaVersion: "1.0", name: "Rowan the Elder" });

      await button("Duplicate").click();
      await page.getByRole("link", { name: "Open the copy" }).click();
      await expect(page).not.toHaveURL(new RegExp(characterId));
      await expect(button("Test Might")).toBeVisible();

      await sheet.open(characterId, "/manage");
      await button("Archive").click();
      await expect(dialog.getByRole("heading")).toHaveText("Archive Rowan the Elder?");
      await dialog.getByRole("button", { name: "Archive" }).click();
      await expect(page.getByText("This character is archived")).toBeVisible();
      await expect(button("Add a picture")).toBeHidden();
      await expect(button("Rename")).toBeEnabled();
      await expectDrawnWell(page);
      await views.getByRole("link", { name: "Hero" }).click();
      await expect(button("Test Might")).toBeDisabled();
      await page.getByRole("link", { name: "Go to Manage" }).click();
      await button("Recover").click();
      await expect(page.getByText("This character is archived")).toBeHidden();
      await expect(button("Archive")).toBeEnabled();
    });

    test("someone reads the history of a character", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog, result } = sheet;
      const characterId = await trailCharacter(page);
      await sheet.open(characterId);
      await sheet.less("Health").click();
      await button("Test Might").click();
      await expect(result("Test Might")).toBeVisible();
      await button("Add to Gear").click();
      await dialog.getByRole("button", { name: /^Something of your own/ }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Lucky button");
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await sheet.saved();

      await page.getByRole("link", { name: "Manage" }).click();
      await page.getByRole("link", { name: /^Activity/ }).click();
      const history = page.getByRole("list", { name: "Activity" });
      const sentences = history.getByRole("listitem");
      await expect(sentences).toHaveText([/^Lucky button added/, /^Test Might: 4/, /^Health/, /^Created/]);
      await expectDrawnWell(page);
      // A roll can still be pushed from here.
      await history.getByRole("button", { name: /Test Might/ }).click();
      await expect(dialog.getByRole("region", { name: "Result of Test Might" })).toContainText(
        "Weak success",
      );
      await dialog.getByRole("button", { name: "Push" }).click();
      await expect(dialog).toBeHidden();
      await expect(sentences.first()).toContainText("Test Might, pushed:");

      // The same without a network, and for all characters as one list.
      await context.setOffline(true);
      await expect(page.getByText("You are offline")).toBeVisible();
      await expect(sentences.first()).toContainText("Test Might, pushed:");
      await context.setOffline(false);
      await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Characters" }).click();
      await page.getByRole("link", { name: "Activity of your characters" }).click();
      const played = page.getByRole("list", { name: "Changes and rolls" });
      await expect(played.getByRole("listitem")).toHaveCount(5);
      await expect(played.getByRole("listitem").nth(1)).toContainText("Lucky button added");
      await expect(played.getByRole("listitem").first()).toContainText("Rowan");
      await expectDrawnWell(page);
      await played.getByRole("link").first().click();
      await expect(history).toBeVisible();
    });

    test("someone moves a character to other rules and back", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog } = sheet;
      const characterId = await trailCharacter(page);
      const next = await publishNext(page, characterId, nextDocument, {
        version: "1.1.0",
        notes: "Packs have a limit now.",
      });
      await extend(page, { ...next, name: "Deep Snow", item: "Sled" });
      await sheet.open(characterId, "/manage");
      const rules = page.getByRole("link", { name: /^Rules and extensions/ });
      await expect(rules).toContainText("Winter Trail 1.0.0");
      await expect(rules).toContainText("1.1.0 is out");

      await page.getByRole("link", { name: /^Rules texts/ }).click();
      await page.getByRole("searchbox", { name: "Find in the table" }).fill("lantern");
      await page.getByText("Lantern", { exact: true }).click();
      await expect(page.getByText("The lantern shows the way.")).toBeVisible();
      await expect(page.getByText("Crow", { exact: true })).toBeHidden();
      await expectDrawnWell(page);
      await page.goBack();

      await rules.click();
      await button(/^Move to Winter Trail 1\.1\.0/).click();
      await expect(dialog).toContainText("Packs have a limit now.");
      await expect(dialog).toContainText("The character fits these rules");
      await expect(dialog).toContainText("New values: Max load");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Move to it" }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText("Now: Winter Trail 1.1.0")).toBeVisible();

      await button(/^Add Deep Snow 1\.0\.0/).click();
      await dialog.getByRole("button", { name: "Add it" }).click();
      await expect(page.getByText("Now: Winter Trail 1.1.0 · Deep Snow 1.0.0")).toBeVisible();
      await expectDrawnWell(page);
      await page.getByRole("link", { name: "Hero" }).click();
      await button("Add to Gear").click();
      await expect(dialog.getByRole("button", { name: "Sled" })).toBeVisible();
      await page.keyboard.press("Escape");
      await page.goBack();
      await button(/^Go back to the rules before/).click();
      await dialog.getByRole("button", { name: "Go back" }).click();
      await expect(page.getByText("Now: Winter Trail 1.1.0", { exact: true })).toBeVisible();

      // In a campaign its rules are those of the campaign.
      await campaignWith(page, characterId, "The Ninth Gate");
      await sheet.open(characterId, "/manage");
      await expect(page.getByText("The campaign decides which version")).toBeVisible();
      await expect(page.getByRole("link", { name: /^The Ninth Gate/ })).toBeVisible();
      await expect(rules).toBeHidden();
      await expect(button("Duplicate")).toBeHidden();
      await expectDrawnWell(page);
    });

    test("an item gets a picture of its own", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog } = sheet;
      await sheet.open(await trailCharacter(page));
      await button("Add to Gear").click();
      await dialog.getByRole("button", { name: "Rope" }).click();
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await sheet.saved();
      const rope = page.getByRole("list", { name: "Gear" }).getByRole("button", { name: /Rope/ });
      await rope.click();
      await dialog.getByRole("button", { name: "Picture" }).click();
      await expect(dialog.getByRole("textbox", { name: "What the picture shows" })).toHaveValue("Rope");
      await dialog.getByLabel("Picture from this device").setInputFiles(await picture(page, 40, 30));
      await dialog.getByRole("button", { name: "Save" }).click();
      // Back at the item, which has it now, as has the row under the dialog.
      await expect(dialog.getByRole("heading")).toHaveText("Rope");
      await expect(dialog.locator("img")).toBeVisible();
      await expectDrawnWell(page);
      await page.keyboard.press("Escape");
      await expect(rope.locator("img")).toBeVisible();
      await expect(sheet.status).toHaveText("Saved");
    });
  });
}
