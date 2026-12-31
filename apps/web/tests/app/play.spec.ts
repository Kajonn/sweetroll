import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, trailCharacter } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";

// Playing a character on the Winter Trail. Its dice have one side, so every
// result is known.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone plays a character", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog, result } = sheet;
      await sheet.open(await trailCharacter(page));
      await expect(page.getByRole("heading", { name: "Rowan" })).toBeVisible();
      await expectDrawnWell(page);

      // What the rules need and no sheet shows is asked for until it is there.
      const home = page.getByRole("region", { name: "To complete" });
      await home.getByRole("button", { name: "Change Home" }).click();
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog.getByRole("textbox", { name: "Home" })).toHaveAccessibleDescription(
        "This is needed.",
      );
      await dialog.getByRole("textbox", { name: "Home" }).fill("Mill Lane");
      await page.keyboard.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(home).toBeHidden();

      // A value changes, and with it what the rules work out from it.
      const stat = (name: string) =>
        page.getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });
      await stat("Grace").getByRole("button").click();
      await dialog.getByRole("textbox", { name: "Grace" }).fill("40");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(dialog).toContainText("At most 9.");
      await expectDrawnWell(page);
      await dialog.getByRole("textbox", { name: "Grace" }).fill("4");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(stat("Guard")).toContainText("14");
      await stat("Calling").getByRole("button").click();
      await dialog.getByRole("combobox", { name: "Calling" }).selectOption("Scout");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(stat("Calling")).toContainText("Scout");
      await page.getByRole("checkbox", { name: "Frozen" }).click();
      await expect(page.getByRole("checkbox", { name: "Frozen" })).toBeChecked();
      await sheet.saved();

      // A roll starts at once; what can be chosen before it has its own button.
      await button("Test Might").click();
      await expect(result("Test Might")).toContainText("4");
      await expect(result("Test Might")).toContainText("Weak success");
      await expect(page.getByRole("status").filter({ hasText: "Test Might: 4, Weak success" })).toHaveCount(
        1,
      );
      await button("Options for Test Might").click();
      await dialog.getByRole("checkbox", { name: "Edge" }).check();
      await dialog.getByRole("textbox", { name: "Bonus" }).fill("3");
      await dialog.getByRole("button", { name: "Roll" }).click();
      await expect(result("Test Might")).toContainText("Great success");
      await expect(result("Test Might")).toContainText("Might 2 · Bonus 3 · Edge");
      await result("Test Might").getByRole("button", { name: "Push" }).click();
      await expect(result("Test Might")).toContainText("It cannot be pushed more often.");
      await page.getByText("How it was counted").click();
      await expect(result("Test Might")).toContainText("Trail dice (2d1)");
      await expect(result("Test Might")).toContainText("1 of 1");
      await expectDrawnWell(page);
      await result("Test Might").getByRole("button", { name: "Close" }).click();
      await expect(result("Test Might")).toBeHidden();

      // Resources: by a step, by an amount, by a roll, and by what an action does.
      await sheet.less("Health").click();
      await sheet.shows("Health", "11/12");
      await button("Health: 11/12. Change").click();
      await page.getByRole("textbox", { name: "Amount" }).fill("1");
      await button("Subtract").click();
      await sheet.shows("Health", "10/12");
      await sheet.saved();
      await button("Health: 10/12. Change").click();
      await expect(page.getByRole("combobox", { name: "Use a roll" })).toContainText("8 – Might: 8");
      await expectDrawnWell(page);
      await button("Subtract the roll").click();
      await sheet.shows("Health", "2/12");
      await expect(page.getByText("Badly hurt: rest soon.")).toBeVisible();
      await button("Eat a ration").click();
      await sheet.shows("Supplies", "4/5");
      await button("Make camp").click();
      await sheet.shows("Health", "12/12");
      await expect(page.getByText("Badly hurt: rest soon.")).toBeHidden();

      // Cards leave the deck until it is shuffled.
      await button(/^Draw an omen/).click();
      await expect(result("Draw an omen").getByText(/shows the way/)).toHaveCount(2);
      await button(/^Draw an omen.*1 of 3/).click();
      await expect(result("Draw an omen").getByText(/shows the way/)).toHaveCount(1);
      await expect(button(/^Draw an omen.*0 of 3/)).toBeDisabled();
      await button("Shuffle the omens").click();
      await expect(button(/^Draw an omen.*3 of 3/)).toBeEnabled();

      // The other sheet of the character has its own address.
      await page.getByRole("link", { name: "Story" }).click();
      await expect(page).toHaveURL(/\?sheet=story$/);
      await button("Change Tongues").click();
      await dialog.getByRole("checkbox", { name: "Old speech" }).check();
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("River speech, Old speech")).toBeVisible();
      await button("Change Notes").click();
      await dialog.getByRole("textbox", { name: "Notes" }).fill("Owes the ferryman.\n\nTwice.");
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Owes the ferryman.")).toBeVisible();
      await sheet.saved();
      await expectDrawnWell(page);
      await page.reload();
      await expect(page.getByText("Owes the ferryman.")).toBeVisible();
    });

    test("someone adds, uses, changes and removes items", async ({ context }) => {
      const page = await signedIn(context, someone());
      const sheet = sheetOf(page);
      const { button, dialog, result } = sheet;
      await sheet.open(await trailCharacter(page));
      const gear = page.getByRole("list", { name: "Gear" });

      await button("Add to Gear").click();
      await dialog.getByRole("searchbox", { name: "Find" }).fill("spe");
      const offered = dialog.getByRole("list", { name: "Winter Trail" });
      await expect(offered.getByRole("listitem")).toHaveCount(1);
      await dialog.getByRole("button", { name: "Ash spear" }).click();
      // The button that had the focus is gone, and what the dialog asks for next has it.
      await expect(dialog.getByRole("heading")).toBeFocused();
      await dialog.getByRole("textbox", { name: "Reach" }).fill("3");
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await expect(gear).toContainText("Reach 3 · Drawn");
      await gear.getByRole("button", { name: "Strike" }).click();
      await expect(result("Ash spear: Strike")).toContainText("3");
      await gear.getByRole("button", { name: "Damage" }).click();
      await expect(result("Ash spear: Damage")).toContainText("3");

      // Without a network items are kept here, and their dice wait for the server.
      await context.setOffline(true);
      await button("Add to Gear").click();
      await expect(dialog.getByRole("button", { name: "Rope" })).toBeVisible();
      await dialog.getByRole("button", { name: /^Something of your own/ }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Lucky button");
      await dialog.getByRole("textbox", { name: "Quantity" }).fill("2");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await expect(gear).toContainText("Lucky button");
      await expect(gear.getByRole("button", { name: "Strike" })).toBeDisabled();
      await expect(sheet.status).toHaveText("Changes pending");
      await context.setOffline(false);
      await sheet.saved();
      await expect(gear).toContainText("× 2");

      await gear.getByRole("button", { name: /Ash spear/ }).click();
      await dialog.getByRole("textbox", { name: "Reach" }).fill("1");
      await dialog.getByRole("checkbox", { name: "Drawn" }).uncheck();
      await dialog.getByRole("button", { name: "Save" }).click();
      await expect(gear).toContainText("Reach 1");
      await expect(gear).not.toContainText("Drawn");
      await gear.getByRole("button", { name: /Lucky button/ }).click();
      await dialog.getByRole("button", { name: "Remove" }).click();
      await expect(dialog).toContainText("Lucky button");
      await dialog.getByRole("button", { name: "Remove" }).last().click();
      await expect(gear).not.toContainText("Lucky button");
      await sheet.saved();
    });
  });
}

test("a character that is archived can be read", async ({ context }) => {
  const page = await signedIn(context, someone());
  const id = await trailCharacter(page);
  await api(page, "PATCH", `/characters/${id}`, {
    command: "archive",
    expectedRevision: 1,
    idempotencyKey: crypto.randomUUID(),
  });
  const sheet = sheetOf(page);
  await sheet.open(id);
  await expect(page.getByText("This character is archived")).toBeVisible();
  await expect(sheet.less("Health")).toBeHidden();
  await expect(sheet.button("Test Might")).toBeDisabled();
  await expect(sheet.button("Add to Gear")).toBeHidden();
});

test("two devices roll on the same character", async ({ context, device }) => {
  const person = someone();
  const page = await signedIn(context, person);
  const id = await trailCharacter(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  const phone = sheetOf(await signedIn(await device({ viewport: { width: 360, height: 640 } }), person));
  await phone.open(id);
  await phone.button("Test Might").click();
  await expect(phone.result("Test Might")).toBeVisible();
  // The other device lists it, and shows no result of its own.
  await expect(page.getByRole("region", { name: "Latest rolls" })).toContainText("Test Might");
  await expect(sheet.result("Test Might")).toBeHidden();
  await page.getByRole("button", { name: /^Test Might.*Weak success/ }).click();
  await expect(sheet.dialog).toContainText("Trail dice (2d1)");
});
