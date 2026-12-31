import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, savedDraft } from "../support/builder.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { trailDocument } from "../support/trail.ts";

// Making the actions of a system. Dice with one side make every result known.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes a roll with outcomes, a choice and a push", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, select, row } = builder;
      await builder.open(await draftOf(page), "attributes");
      await builder.addKind("Hero");
      await builder.addAttribute("Might", "Whole number");
      await field("Starts at").fill("3");

      await builder.go("Dice");
      await expect(page.getByText("What do players do with a button?")).toBeVisible();
      await button("Action").click();
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(dialog.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
        "Give it a name.",
      );
      await dialog.getByRole("textbox", { name: "Name" }).fill("Climb");
      await dialog.getByRole("combobox", { name: "Dice" }).selectOption("2d6");
      await dialog.getByRole("combobox", { name: "Add an attribute" }).selectOption("Might");
      await expectDrawnWell(page);
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(page.getByText("The roll: 2d6 + Might")).toBeVisible();

      await select("Die").selectOption("Other");
      await field("Sides").fill("1");
      await button("Outcome").click();
      await field("Name").last().fill("Up you go");
      await field("Total").fill("6");
      await row("Up you go").click();
      await button("Outcome").click();
      await expect(select("Applies when the total is")).toHaveValue("otherwise");
      await field("Name").last().fill("You slip");
      await row("You slip").click();
      await button("Choice").click();
      await field("Name").last().fill("Good rope");
      await row("Good rope").click();
      await expect(page.getByText("The roll: 2d1 + Might + 1 if Good rope")).toBeVisible();
      await page.getByText("Pushes", { exact: true }).click();
      await page.getByRole("checkbox", { name: "Players can push this roll" }).click();
      await expect(field("A success is a total of")).toHaveValue("6");
      await expectDrawnWell(page);
      await builder.saved();

      const sheet = width < 1024 ? page.getByRole("main") : builder.preview;
      if (width < 1024) await page.getByRole("link", { name: "Preview the sheet" }).click();
      const result = page.getByRole("region", { name: "Result of Climb" });
      await sheet.getByRole("button", { name: "Climb", exact: true }).click();
      await expect(result).toContainText("5");
      await expect(result).toContainText("You slip");
      await result.getByRole("button", { name: "Close" }).click();
      await sheet.getByRole("button", { name: "Options for Climb" }).click();
      await dialog.getByRole("checkbox", { name: "Good rope" }).click();
      await dialog.getByRole("button", { name: "Roll" }).click();
      await expect(result).toContainText("Up you go");
      await expectDrawnWell(page);
    });
  });
}

test("the formula of a roll can be written, and read as a list again", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, field, select } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "dice/test_might");
  await button("Write the formula").click();
  const formula = field("Formula of the roll");
  await formula.fill("2d6 +");
  await expect(formula).toHaveAccessibleDescription(/The formula stops too early\./);
  await formula.fill('countSuccesses(group("trail", "Trail dice", dice(4, 6)), 5) - 1');
  await button("Choose from lists").click();
  await expect(field("How many")).toHaveValue("4");
  await expect(select("What counts")).toHaveValue("countAtLeast");
  await page.getByText("More about these dice").click();
  await select("One more die for each point of").selectOption("Might");
  await expect(page.getByText("The roll: how many of 4 + Might × d6 show 5 or more − 1")).toBeVisible();
  await select("Roll again and add").selectOption("On the highest side");
  // The push knows the dice by their name, and what is done with them.
  await builder.saved();
  const saved = await savedDraft(page, systemId);
  const action = saved.actions.find(({ id }) => id === "test_might");
  expect(action?.kind === "roll" && action.pushPolicy).toBeFalsy();
  const source = saved.expressions.find(({ id }) => action?.kind === "roll" && id === action.expressionId);
  expect(source?.source).toBe(
    'countSuccesses(group("trail", "Trail dice", explode(dice(4 + fields.might, 6))), 5) - 1',
  );
});

test("dice with sides of their own count symbols", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, select, preview } = builder;
  await builder.open(await draftOf(page, { document: trailDocument }), "dice");
  await button("Die with your own sides").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Fate die");
  await dialog.getByRole("textbox", { name: "How many sides" }).fill("2");
  await dialog.getByRole("button", { name: "Add" }).click();
  for (const side of ["Side 1", "Side 2"]) {
    const symbols = page.getByRole("group", { name: side }).getByRole("textbox", { name: "Symbols" });
    await symbols.fill("Star, star");
    await symbols.press("Enter");
    await expect(symbols).toHaveValue("star×2");
  }
  await expectDrawnWell(page);
  await page.getByRole("link", { name: "All actions" }).click();
  await button("Action").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Ask fate");
  await dialog.getByRole("button", { name: "Add" }).click();
  await select("Die").selectOption("Fate die");
  await field("How many").fill("3");
  await select("What counts").selectOption("How many star");
  await expect(page.getByText("The roll: how many star on 3 × Fate die")).toBeVisible();
  await builder.saved();
  await preview.getByRole("button", { name: "Ask fate", exact: true }).click();
  await expect(page.getByRole("region", { name: "Result of Ask fate" })).toContainText("6");
});

test("a deck is made, drawn from and deleted with its actions", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, select, preview } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "dice");
  await button("Deck of cards").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Weather");
  await dialog.getByRole("button", { name: "Add" }).click();
  await field("Card 1").fill("Snow");
  await field("What it says").fill("The pass is closed.");
  await button("Card").click();
  await field("Card 2").fill("Sun");
  await expectDrawnWell(page);
  await page.getByRole("link", { name: "All actions" }).click();
  await button("Action").click();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Look at the sky");
  await dialog.getByRole("combobox", { name: "What it does" }).selectOption("Draws cards");
  await dialog.getByRole("combobox", { name: "Deck" }).selectOption("Weather");
  await dialog.getByRole("button", { name: "Add" }).click();
  await field("How many cards").fill("2");
  await builder.saved();
  await preview.getByRole("button", { name: "Look at the sky" }).click();
  await expect(page.getByRole("region", { name: "Result of Look at the sky" })).toContainText(
    "The pass is closed.",
  );

  await page.getByRole("link", { name: "All actions" }).click();
  await page.getByRole("link", { name: /^Weather/ }).click();
  await button("Delete the deck").click();
  await expect(page.getByRole("heading", { name: "Actions" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Look at the sky/ })).toBeHidden();
  await builder.saved();
  expect((await savedDraft(page, systemId)).decks?.map(({ id }) => id)).toEqual(["omen_deck"]);
  await expect(select("Deck")).toBeHidden();
});

test("a rest changes several resources, and stays off the sheet when asked", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, select, field, preview } = builder;
  await builder.open(await draftOf(page, { document: trailDocument }), "dice/camp");
  await button("Another resource").click();
  await select("What happens").last().selectOption("Goes down");
  await field("By").fill("2");
  await builder.saved();
  await preview.getByRole("button", { name: "Health: 1 less" }).click();
  await preview.getByRole("button", { name: "Make camp" }).click();
  await expect(preview.getByRole("button", { name: /^Supplies: .*Change/ })).toHaveText("3/5");
  await expect(preview.getByRole("button", { name: /^Health: .*Change/ })).toHaveText("12/12");
  await page.getByRole("checkbox", { name: "Show it on the sheet" }).click();
  await expect(preview.getByRole("button", { name: "Make camp" })).toBeHidden();
  await page.getByRole("link", { name: "All actions" }).click();
  await expect(page.getByRole("link", { name: /^Make camp/ })).toContainText("On no sheet");
});

test("a roll can be made against another character", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, field, select } = builder;
  const systemId = await draftOf(page, { document: trailDocument });
  await builder.open(systemId, "dice/test_might");
  await page.getByText("Another character", { exact: true }).click();
  await select("Against another character").selectOption("If the player chooses one");
  await page.getByText("Numbers beside the result", { exact: true }).first().click();
  await button("Number").click();
  await field("Name").last().fill("Margin");
  await field("Formula of the number").fill("roll.total - ");
  await select("Add to the formula").selectOption("Guard of the other");
  await expect(page.getByText("Says: the total − Guard of the other")).toBeVisible();
  await page.getByText("Text of the result", { exact: true }).click();
  await select("Add to the text").selectOption("Margin");
  await builder.saved();
  await expect(button(/^\d+ problems?$/)).toBeHidden();
  const action = (await savedDraft(page, systemId)).actions.find(({ id }) => id === "test_might");
  expect(action).toMatchObject({
    target: { entityId: "hero", optional: true },
    details: [{ id: "number_1", label: "Margin" }],
    outputTemplate: expect.stringMatching(/ \{detail\.number_1\}$/),
  });
});
