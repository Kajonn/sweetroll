import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, savedDraft } from "../support/builder.ts";
import { press, tabTo } from "../support/keyboard.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// Making a system: its attributes, the preview, and that nothing typed is lost.

const labels = async (page: Page, systemId: string) =>
  (await savedDraft(page, systemId)).entities[0]?.fields.map(({ label }) => label);

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes a character that others can play", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { preview, field, select, dialog, button } = builder;
      const systemId = await draftOf(page);
      await builder.open(systemId);
      await field("What it is for").fill("Crews on a cold sea");
      await select("Colors").selectOption("Blue");
      await expectDrawnWell(page);

      await builder.go("Attributes");
      await expect(page.getByText("Who is this system about?")).toBeVisible();
      await expectDrawnWell(page);
      await builder.addKind("Hero");
      await builder.addAttribute("Might", "Whole number");
      await field("Starts at").fill("3");
      await builder.addAttribute("Guard", "Calculated");
      await field("Formula").fill("10 + ");
      await select("Add to the formula").selectOption("Might");
      await expect(field("Formula")).toHaveValue("10 + fields.might");
      await expect(page.getByText("Says: 10 + Might")).toBeVisible();
      await builder.addAttribute("Health", "Resource");
      await select("Highest value").selectOption("A formula");
      await field("Highest").fill("8 + fields.might");
      await builder.addAttribute("Calling", "One of several");
      await field("Choice 1").fill("Warden");
      await field("Another choice").fill("Scout");
      await page.keyboard.press("Enter");
      await expect(field("Choice 2")).toHaveValue("Scout");
      await select("Starts with").selectOption("Scout");
      await builder.saved();
      await expectDrawnWell(page);

      // The sheet follows, beside the editor or on a screen of its own.
      const sheet = width < 1024 ? page.getByRole("main") : preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      await expect(sheet.getByRole("list", { name: "Hero" }).first()).toContainText("Might3");
      await expect(sheet.getByRole("list", { name: "Hero" }).first()).toContainText("Guard13");
      await expect(sheet.getByText("Scout")).toBeVisible();
      const health = sheet.getByRole("button", { name: /^Health: .*Change/ });
      await expect(health).toHaveText("11/11");
      await sheet.getByRole("button", { name: "Health: 1 less" }).click();
      await expect(health).toHaveText("10/11");
      await expectDrawnWell(page);
      if (width < 1024) await page.getByRole("link", { name: "Back to the builder" }).click();

      await button("Publish").click();
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Publish" }).click();
      await expect(dialog.getByRole("status")).toContainText("Version 1.0.0 is published");
      await dialog.getByRole("link", { name: "Make a character on it" }).click();
      await field("Name").fill("Rowan");
      await button("Create").click();
      await expect(page.getByRole("heading", { name: "Rowan" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^Health: .*Change/ })).toHaveText("11/11");
    });
  });
}

test("a mistake is shown where it is, and can be undone", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { field, dialog, button, row } = builder;
  await builder.open(await draftOf(page, { document: trailDocument }), "attributes");
  await row("Might").click();
  await button("Delete").click();
  await expect(dialog).toContainText("Strike, Test Might");
  await expectDrawnWell(page);
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(row("Might")).toBeHidden();
  await button("2 problems").click();
  await expectDrawnWell(page);
  await dialog.getByRole("button", { name: "Close" }).click();
  // Nothing is published with a problem in it.
  await button("Publish").click();
  await expect(dialog).toContainText("What is wrong with the draft");
  await dialog.getByRole("button", { name: "Close" }).click();
  await button("Undo").click();
  await expect(row("Might")).toBeVisible();
  await expect(button("2 problems")).toBeHidden();

  await row("Guard").click();
  await field("Formula").fill("10 + fields.grce");
  await expect(field("Formula")).toHaveAccessibleDescription(/Nothing here is called grce\./);
  await expect(page.getByText("The preview is from before the last changes")).toBeVisible();
  await row("Home").click();
  await button("1 problem").click();
  await dialog.getByRole("link", { name: /Hero: Guard/ }).click();
  await expect(dialog).toBeHidden();
  await field("Formula").fill("20 + fields.grace");
  await expect(button("1 problem")).toBeHidden();
  await expect(builder.preview.getByText("21")).toBeVisible();
});

test("a name in formulas can change, and what reads it follows", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "attributes");
  await builder.row("Grace").click();
  await page.getByText("More settings").click();
  const identifier = builder.field("Name in formulas");
  await identifier.fill("might");
  await expect(identifier).toHaveAccessibleDescription(/Something else has this name\./);
  await identifier.fill("agility");
  await identifier.press("Enter");
  await builder.saved();
  await builder.row("Guard").click();
  await expect(builder.field("Formula")).toHaveValue("10 + fields.agility");
  await expect(page.getByRole("button", { name: /problem/ })).toBeHidden();
});

test("attributes are put in order with a mouse and with the keyboard", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const systemId = await draftOf(page);
  await builder.open(systemId, "attributes");
  await press(builder.button("Kind of character"));
  await page.keyboard.type("Hero");
  await page.keyboard.press("Enter");
  for (const name of ["Might", "Grace", "Wits"]) {
    await press(builder.button("Attribute of Hero"));
    await page.keyboard.type(name);
    await page.keyboard.press("Enter");
    await expect(builder.dialog).toBeHidden();
  }
  await press(builder.row("Wits"));
  const handle = (name: string) => page.getByRole("button", { name: new RegExp(`^Move ${name}`) });
  await tabTo(handle("Might"));
  await page.keyboard.press("ArrowDown");
  await expect(handle("Might")).toBeFocused();
  await expect(page.getByText("Might is number 2 of 3")).toBeAttached();
  await builder.saved();
  await expect.poll(() => labels(page, systemId)).toEqual(["Grace", "Might", "Wits"]);

  const place = async (name: string) => (await handle(name).boundingBox()) ?? { x: 0, y: 0, height: 0 };
  const [from, to] = [await place("Wits"), await place("Grace")];
  await page.mouse.move(from.x + 20, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => labels(page, systemId)).toEqual(["Wits", "Grace", "Might"]);
});

test("what is typed without a connection is saved when it is back", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const systemId = await draftOf(page);
  await builder.open(systemId);
  await expect(builder.field("Name")).toBeVisible();
  await context.setOffline(true);
  await builder.field("What it is for").fill("Written at sea");
  await expect(page.getByText("Changes pending")).toBeVisible();
  await context.setOffline(false);
  await builder.saved();
  expect((await savedDraft(page, systemId)).metadata.description).toBe("Written at sea");

  // Going elsewhere at once loses nothing either.
  await builder.field("What it is for").fill("Written in a hurry");
  await page.getByRole("link", { name: "Characters" }).click();
  await expect
    .poll(async () => (await savedDraft(page, systemId)).metadata.description)
    .toBe("Written in a hurry");
  await page.goBack();
  await expect(builder.field("What it is for")).toHaveValue("Written in a hurry");
});

test("two devices that change a draft ask which of them goes on", async ({ context, device }) => {
  const person = someone();
  const here = builderOf(await signedIn(context, person));
  const there = builderOf(await signedIn(await device(), person));
  const systemId = await draftOf(here.page);
  await here.open(systemId);
  await there.open(systemId);
  await expect(there.field("Name")).toHaveValue("Salt and Sail");
  await here.field("What it is for").fill("From here");
  await here.saved();
  await there.field("What it is for").fill("From there");
  await expect(there.dialog).toContainText("The draft was changed somewhere else");
  await expectDrawnWell(there.page);
  await there.dialog.getByRole("button", { name: "Take the other one" }).click();
  await expect(there.field("What it is for")).toHaveValue("From here");
  await there.button("Undo").click();
  await there.saved();

  await here.field("Language of its texts").fill("sv");
  await here.dialog.getByRole("button", { name: "Keep what is here" }).click();
  await here.saved();
  const { metadata } = await savedDraft(here.page, systemId);
  expect(metadata).toMatchObject({ description: "From here", language: "sv" });
});
