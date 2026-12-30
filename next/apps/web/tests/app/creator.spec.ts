import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import {
  advancedD20Document,
  customDiceDocument,
  customDiceFixtures,
  d6SuccessPoolDocument,
  d20Document,
  dynamicPoolDocument,
  dynamicPoolFixtures,
  movesDocument,
  namedDicePoolDocument,
} from "@sweetroll/rules/fixtures";
import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf, newestSystem, savedDraft } from "../support/builder.ts";
import { api, characterOn, publish } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";

// From an idea to a character that is played: what someone makes in the
// builder is what players get on their sheets.

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: HEIGHTS[width] } });

    test("someone makes a small system and plays it, without a formula", async ({ context }) => {
      const page = await signedIn(context, someone());
      const builder = builderOf(page);
      const { button, dialog, field, select } = builder;
      await page.goto("/systems/new");
      await field("Name").fill("Lantern Bay");
      await button("Create").click();
      await expect(page.getByRole("heading", { name: "Lantern Bay", level: 1 })).toBeVisible();
      await field("What it is for").fill("Keepers of a harbour light.");
      await select("Usual die").selectOption("d6");
      await builder.go("Attributes");
      await builder.addKind("Keeper");
      await builder.addAttribute("Nerve", "Whole number", { of: "Keeper" });
      await field("Starts at").fill("2");
      await builder.addAttribute("Oath", "Text", { of: "Keeper" });

      await builder.go("Dice");
      await button("Action").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill("Hold the light");
      await dialog.getByRole("combobox", { name: "Dice" }).selectOption("2d6");
      await dialog.getByRole("combobox", { name: "Add an attribute" }).selectOption("Nerve");
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(page.getByText("The roll:")).toHaveText("The roll: 2d6 + Nerve");
      await builder.saved();
      await expectDrawnWell(page);

      // All of it is there after a new start.
      await page.reload();
      await expect(page.getByText("The roll:")).toHaveText("The roll: 2d6 + Nerve");
      await builder.go("Basics");
      await expect(field("What it is for")).toHaveValue("Keepers of a harbour light.");
      await expect(select("Usual die")).toHaveValue("d6");

      await button("Publish").click();
      await dialog.getByRole("textbox", { name: "What is new" }).fill("The first light.");
      await dialog.getByRole("button", { name: "Publish" }).click();
      await dialog.getByRole("link", { name: "Make a character on it" }).click();
      await field("Name").fill("Ines");
      await button("Create").click();
      await expect(page.getByRole("heading", { name: "Ines" })).toBeVisible();
      await page.getByRole("button", { name: "Hold the light", exact: true }).click();
      await expect(page.getByRole("region", { name: "Result of Hold the light" })).toBeVisible();
      await expectDrawnWell(page);
      await page.goto(`/systems/${await newestSystem(page)}/versions`);
      await expect(page.getByRole("list", { name: "Versions, the newest first" })).toContainText(
        "The first light.",
      );
    });
  });
}

type Rules = {
  readonly name: string;
  readonly document: SystemDocumentV1;
  readonly action: string;
  /** How the builder says what is rolled. */
  readonly says: RegExp;
  /** What the result has besides its total. */
  readonly shows: RegExp;
};
const [fudge, symbols] = customDiceFixtures;
const [doubles, difficulty, step, keep] = dynamicPoolFixtures;
const pool = (fixture: (typeof dynamicPoolFixtures)[number], says: RegExp, shows: RegExp): Rules => ({
  name: fixture.name,
  document: dynamicPoolDocument(fixture),
  action: fixture.label,
  says,
  shows,
});

/** One system for each way in which rules can use dice. */
const EACH: readonly Rules[] = [
  {
    name: "dice with faces of their own",
    document: customDiceDocument(fudge!),
    action: fudge!.action,
    says: /4 × Compass die/,
    shows: /Against|Still|With/,
  },
  {
    name: "dice with symbols",
    document: customDiceDocument(symbols!),
    action: symbols!.action,
    says: /Signal/,
    shows: /Spark|Haze|Echo/,
  },
  pool(doubles, /Percentile/, /Percentile/),
  pool(difficulty, /Pool size/, /Signal/),
  pool(step, /Trait die/, /Trait[\s\S]*Wild/),
  pool(keep, /Pool size/, /Blades/),
  {
    name: "outcomes with names",
    document: movesDocument(),
    action: "Make Move",
    says: /2d6/,
    shows: /Strong hit|Weak hit|Miss/,
  },
  {
    name: "a pool of named dice",
    document: namedDicePoolDocument(),
    action: "Test Pool",
    says: /Attribute/,
    shows: /Attribute[\s\S]*Skill/,
  },
];

for (const { name, document, action, says, shows } of EACH) {
  test(`${name}: the builder shows what players get`, async ({ context }) => {
    const page = await signedIn(context, someone());
    const builder = builderOf(page);
    const { button, dialog, field, preview } = builder;
    await builder.open(await draftOf(page, { name, document }), "dice");
    await page.getByRole("link", { name: new RegExp(`^${action}`) }).click();
    await expect(page.getByRole("heading", { name: action, level: 2 })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(says);
    await expect(button(/problem/)).toBeHidden();
    const result = page.getByRole("region", { name: `Result of ${action}` });
    await preview.getByRole("button", { name: action, exact: true }).click();
    await expect(result).toContainText(shows);
    await expectDrawnWell(page);

    await button("Publish").click();
    await dialog.getByRole("button", { name: "Publish" }).click();
    await dialog.getByRole("link", { name: "Make a character on it" }).click();
    await field("Name").fill("Rin");
    await button("Create").click();
    await page.getByRole("button", { name: action, exact: true }).click();
    await expect(result).toContainText(shows);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHTS[width] });
      await expectDrawnWell(page);
    }
  });
}

test("what characters carry and what a table says work out their values", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, field, preview, row } = builder;
  await builder.open(
    await draftOf(page, { name: "Roadwardens", document: advancedD20Document() }),
    "attributes",
  );
  await row("Health").click();
  await expect(field("Highest")).toHaveValue(/^lookupBand\(/);
  const defense = (sheet: typeof preview) => sheet.getByRole("listitem").filter({ hasText: /^Defense/ });
  await expect(defense(preview)).toBeVisible();
  const before = await defense(preview).innerText();
  await button("Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await dialog.getByRole("link", { name: "Make a character on it" }).click();
  await field("Name").fill("Tarin");
  await button("Create").click();
  const sheet = page.getByRole("main");
  await expect(defense(sheet)).toHaveText(before.replaceAll("\n", ""));
  await page.getByRole("button", { name: "Add to Equipment" }).click();
  await dialog.getByRole("button", { name: /Leather/ }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(defense(sheet)).toContainText("12");
  await page.getByRole("button", { name: "Inspect armor", exact: true }).click();
  await expect(page.getByRole("region", { name: /^Result of/ })).toContainText("Armor check: 4");
});

test("someone changes one thing of a starter, and everything else stays", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { field, preview, row } = builder;
  await page.goto("/systems/new");
  await page.getByRole("button", { name: /d20/i }).first().click();
  await expect(page).toHaveURL(/\/systems\/[0-9a-f-]{36}/);
  const systemId = await newestSystem(page);
  const start = await savedDraft(page, systemId);
  await field("What it is for").fill("For one evening.");
  await builder.saved();
  const { metadata, ...rest } = await savedDraft(page, systemId);
  const { metadata: first, ...same } = start;
  expect(rest).toEqual(same);
  expect(metadata).toEqual({ ...first, description: "For one evening." });

  // A formula of the starter is one like any other.
  await builder.go("Attributes");
  await row("Defense").click();
  await expect(field("Formula")).toHaveValue("10 + fields.modifier");
  await expect(preview.getByRole("listitem").filter({ hasText: /^Defense/ })).toContainText("10");
  await field("Formula").fill("12 + fields.modifier");
  await builder.saved();
  await expect(preview.getByRole("listitem").filter({ hasText: /^Defense/ })).toContainText("12");
  const { expressions, ...others } = await savedDraft(page, systemId);
  expect(others).toEqual({ ...rest, metadata, expressions: undefined });
  expect(expressions.filter(({ source }, index) => source !== rest.expressions[index]?.source)).toMatchObject(
    [{ source: "12 + fields.modifier" }],
  );
});

test("a version that characters could lose something by says so before", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const { button, dialog, row } = builder;
  await publish(page, d20Document);
  await builder.open(await newestSystem(page), "attributes");
  await row("Ancestry").click();
  await button("Delete").click();
  await builder.saved();
  await button("Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Characters on version 1.0.0 can lose something");
  await expectDrawnWell(page);
  await expect(dialog.getByRole("button", { name: "Publish" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await button("Undo").click();
  await builder.saved();
  await button("Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await expect(dialog.getByRole("status")).toContainText("Version 1.1.0 is published");
  await dialog.getByRole("button", { name: "Done" }).click();

  // It is still possible, for someone who means it.
  await button("Do it again").click();
  await builder.saved();
  await button("Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await dialog.getByRole("checkbox", { name: "Publish it all the same, as 2.0.0" }).click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await expect(dialog.getByRole("status")).toContainText("Version 2.0.0 is published");
});

/** A sheet on rules that someone made a little wrong. */
async function sheetOn(page: Page, change: (document: SystemDocumentV1) => void): Promise<void> {
  const document = structuredClone(d20Document);
  change(document);
  await page.goto(`/characters/${await characterOn(page, await publish(page, document))}`);
}
const checkOf = (document: SystemDocumentV1) => {
  const check = document.actions.find(({ id }) => id === "check");
  if (check?.kind !== "roll") throw new Error("The system of the tests has no check.");
  return check;
};
const setFormula = (document: SystemDocumentV1, id: string, source: string) => {
  const expression = document.expressions.find((one) => one.id === id);
  if (expression) expression.source = source;
};

test("a table without the row that is looked for gives the other value and says so", async ({ context }) => {
  const page = await signedIn(context, someone());
  await sheetOn(page, (document) => {
    const [hero] = document.entities;
    document.referenceData.push({
      id: "peoples",
      label: "Peoples",
      keyColumn: "name",
      columns: { name: "text", bonus: "number" },
      records: [{ id: "human", label: "Human", values: { name: "human", bonus: 2 } }],
    });
    hero?.fields.push({
      kind: "computed",
      id: "gift",
      label: "Gift",
      valueType: "number",
      expressionId: "gift_formula",
    });
    document.expressions.push({
      id: "gift_formula",
      context: "computed",
      resultType: "number",
      source: 'lookup("peoples", fields.ancestry, "bonus")',
      fallback: 0,
    });
    document.sheets[0]?.sections[0]?.elements.push({ kind: "field", id: "show_gift", fieldId: "gift" });
  });
  const gift = page.getByRole("listitem").filter({ hasText: /^Gift/ });
  const people = page.getByRole("button", { name: /^Ancestry/ });
  const choose = async (name: string) => {
    await people.click();
    await page.getByRole("dialog").getByRole("combobox").selectOption(name);
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
  };
  await choose("Human");
  await expect(gift).toContainText("2");
  await choose("Elf");
  await expect(gift).toContainText("0");
  await expect(page.getByText(/Peoples/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Check", exact: true })).toBeEnabled();
  await expectDrawnWell(page);
});

test("a roll with too many dice is refused with a reason", async ({ context }) => {
  const page = await signedIn(context, someone());
  await sheetOn(page, (document) => {
    const check = checkOf(document);
    check.inputs = [];
    setFormula(document, check.expressionId, "dice(fields.ability * 11, 6)");
  });
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const review = page.getByRole("dialog");
  await expect(review).toContainText("Check did not work");
  await expect(review).toContainText("more dice or more steps than are allowed");
  await expect(page.getByRole("region", { name: "Result of Check" })).toBeHidden();
  await expectDrawnWell(page);
});

test("a pool with fewer dice than none is refused, and one without dice has no success", async ({
  context,
}) => {
  const page = await signedIn(context, someone());
  const document = structuredClone(d6SuccessPoolDocument);
  document.slots = [{ id: "gear", label: "Gear", accepts: ["item"] }];
  document.templates = [
    {
      id: "pool_tool",
      label: "Pool tool",
      kind: "item",
      fields: [],
      grantedActions: [
        {
          kind: "roll",
          id: "gear_pool",
          label: "Gear Pool",
          expressionId: "gear_pool_formula",
          inputs: [
            { id: "gear_dice", label: "Gear Dice", valueType: "integer", required: false, default: 0 },
          ],
          outputTemplate: "Gear successes: {total}",
        },
      ],
    },
  ];
  document.expressions.push({
    id: "gear_pool_formula",
    context: "roll",
    resultType: "number",
    source: "countSuccesses(dice(fields.attribute + fields.skill + inputs.gear_dice, 6), 6)",
    fallback: 0,
  });
  document.sheets[0]?.sections[1]?.elements.push({ kind: "slot", id: "show_gear", slotId: "gear" });
  // The formula of a pool is kept as it is written, and one that cannot be rolled is found.
  const builder = builderOf(page);
  await builder.open(await draftOf(page, { document }), "dice/test_pool");
  await builder.button("Write the formula").click();
  const formula = builder.field("Formula of the roll");
  const pool = "countSuccesses(dice(fields.attribute + fields.skill + inputs.bonus_dice, 6), 6)";
  await expect(formula).toHaveValue(pool);
  await formula.fill("countSuccesses(5, 6)");
  await builder.button("1 problem").click();
  await expect(page.getByRole("dialog").getByRole("listitem")).toContainText("Test Pool");
  await page.keyboard.press("Escape");
  await formula.fill(pool);
  await expect(builder.button(/problem/)).toBeHidden();

  const characterId = await characterOn(page, await publish(page, document));
  const saved = () =>
    api<{ character: { revision: number; state: unknown } }>(page, "GET", `/characters/${characterId}`);
  const dialog = page.getByRole("dialog");
  const roll = async (action: string, choice: string, dice: string) => {
    await page.getByRole("button", { name: `Options for ${action}` }).click();
    await dialog.getByRole("textbox", { name: choice }).fill(dice);
    await dialog.getByRole("button", { name: "Roll" }).click();
  };
  await page.goto(`/characters/${characterId}`);
  await page.getByRole("button", { name: "Add to Gear" }).click();
  await dialog.getByRole("button", { name: /Pool tool/ }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Gear Pool", exact: true })).toBeVisible();
  await expect(page.getByRole("banner").or(page.getByRole("main")).getByText("Saved").first()).toBeVisible();

  for (const [action, choice] of [
    ["Test Pool", "Bonus Dice"],
    ["Gear Pool", "Gear Dice"],
  ] as const) {
    const before = await saved();
    await roll(action, choice, "-3");
    await expect(dialog).toContainText(`${action} did not work`);
    await expect(dialog).toContainText("The number of dice must be a whole number and at least 0.");
    await expectDrawnWell(page);
    await dialog.getByRole("button", { name: "Forget it" }).click();
    expect((await saved()).character).toEqual(before.character);
    // Zero dice are a pool like any other.
    await roll(action, choice, "0");
    await expect(page.getByRole("region", { name: new RegExp(`^Result of .*${action}$`) })).toContainText(
      /\d/,
    );
  }
});

test("a roll without an outcome that fits shows its total", async ({ context }) => {
  const page = await signedIn(context, someone());
  await sheetOn(page, (document) => {
    const check = checkOf(document);
    check.outputTemplate = "Rolled {total}";
    check.outcomes = [{ id: "legend", label: "Legend", expressionId: "is_legend" }];
    document.expressions.push({
      id: "is_legend",
      context: "outcome",
      resultType: "boolean",
      source: "roll.total >= 1000",
      fallback: false,
    });
  });
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const result = page.getByRole("region", { name: "Result of Check" });
  await expect(result).toContainText(/\d+/);
  await expect(result).not.toContainText("Legend");
});

test("a sheet that takes too long to work out is not published, and says why", async ({ context }) => {
  const page = await signedIn(context, someone());
  const document = structuredClone(d20Document);
  // Each formula is allowed by itself; the sheet as a whole is not.
  const inner = "min(1, 2, 3, 4, 5, 6, 7, 8)";
  const middle = `max(${Array.from({ length: 8 }, () => inner).join(", ")})`;
  for (let index = 0; index < 40; index += 1) {
    const id = `heavy_${index}`;
    document.entities[0]?.fields.push({
      kind: "computed",
      id,
      label: `Heavy ${index}`,
      valueType: "number",
      expressionId: `${id}_formula`,
    });
    document.expressions.push({
      id: `${id}_formula`,
      context: "computed",
      resultType: "number",
      source: `max(${middle}, ${middle}, ${middle})`,
      fallback: 0,
    });
  }
  const builder = builderOf(page);
  await builder.open(await draftOf(page, { document }));
  await builder.button("Publish").click();
  await expect(builder.dialog).toContainText("What is wrong with the draft");
  await expect(builder.dialog).toContainText(/steps/);
  await expectDrawnWell(page);
});

for (const width of [360, 1280] as const) {
  test(`technical IDs are shown only to someone who asks for them, at ${width} px`, async ({ context }) => {
    const page = await signedIn(context, someone());
    await page.setViewportSize({ width, height: HEIGHTS[width] });
    const versionId = await publish(page, d20Document);
    const systemId = await newestSystem(page);
    const characterId = await characterOn(page, versionId);
    const places: readonly [path: string, shown: RegExp][] = [
      ["/account", /[0-9a-f-]{36}/],
      [`/systems/${systemId}/versions`, new RegExp(versionId)],
      [`/characters/${characterId}`, new RegExp(characterId)],
    ];
    const main = page.getByRole("main");
    const look = async (asked: boolean) => {
      for (const [path, id] of places) {
        await page.goto(path);
        await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(main.getByRole("button").first()).toBeVisible();
        if (asked) await expect(main).toContainText(id);
        else await expect(main).not.toContainText(id);
        await expectDrawnWell(page);
      }
    };
    const debug = page.getByRole("switch", { name: "Show debug information" });
    await look(false);
    await page.goto("/account");
    await debug.click();
    await look(true);
    await page.goto("/account");
    await debug.click();
    await look(false);
  });
}
