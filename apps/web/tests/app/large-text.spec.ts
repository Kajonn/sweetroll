import type { Page } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf } from "../support/builder.ts";
import { characterOn, publish } from "../support/data.ts";
import { HEIGHTS, layoutProblems } from "../support/layout.ts";
import { campaign, characterIn } from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// Someone who reads badly sets the text of the browser to twice its size.

const asLarge = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
/** A long word may break when it is as wide as the screen; nothing else may go wrong. */
const problemsOf = async (page: Page) =>
  (await layoutProblems(page)).filter((problem) => !/is broken over \d+ lines/.test(problem));

for (const width of [360, 1280] as const)
  test(`every screen can be used with text of twice the size at ${width} px`, async ({ context }) => {
    test.setTimeout(60_000);
    const page = await signedIn(context, someone());
    const versionId = await publish(page, trailDocument);
    const sheet = `/characters/${await characterOn(page, versionId)}`;
    const table = `/campaigns/${await campaign(page)}`;
    await characterIn(page, table.split("/").at(-1) ?? "", "Marsh hound");
    const draft = await draftOf(page, { name: "Winter Trail", document: trailDocument });
    await page.setViewportSize({ width, height: HEIGHTS[width] });

    const paths = [
      ...["/characters", "/characters/new", sheet, `${sheet}/manage`, "/campaigns", "/campaigns/new"],
      ...["", "/prepare", "/characters", "/notes", "/items", "/proposals", "/activity"].map(
        (part) => table + part,
      ),
      ...["/scenes", "/displays", "/members", "/invitations", "/rules", "/settings"].map(
        (part) => table + part,
      ),
      ...["/systems", `/systems/${draft}/versions`, `/systems/${draft}/extensions`, "/account", "/display"],
    ];
    const problems: Record<string, string[]> = {};
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeVisible();
      await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
      await asLarge(page);
      const found = await problemsOf(page);
      if (found.length > 0) problems[path] = found;
    }
    const builder = builderOf(page);
    for (const part of ["basics", "attributes", "dice", "items", "sheet", "advanced"]) {
      await builder.open(draft, part);
      await asLarge(page);
      const found = await problemsOf(page);
      if (found.length > 0) problems[part] = found;
    }
    expect(problems).toEqual({});
  });
