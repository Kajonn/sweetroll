import { expect, type Page, test } from "@playwright/test";
import {
  accessibilityProblems,
  HEIGHTS,
  layoutProblems,
  loadAxe,
  THEMES,
  type Theme,
  WIDTHS,
  type Width,
} from "../support/layout.ts";

async function check(page: Page, theme: Theme, width: Width, prepare?: () => Promise<unknown>) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width, height: HEIGHTS[width] });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/stories.html");
  await prepare?.();
  await loadAxe(page);
  const names = await page.evaluate(() => window.storyBook?.names ?? []);
  expect(names.length).toBeGreaterThan(0);

  const found: Record<string, string[]> = {};
  for (const name of names) {
    await page.evaluate(([name, theme]) => window.storyBook?.show(name, theme), [name, theme] as const);
    const problems = [...(await layoutProblems(page)), ...(await accessibilityProblems(page))];
    if (problems.length > 0) found[name] = problems;
  }
  expect(found).toEqual({});
  expect(errors).toEqual([]);
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`every story is drawn well at ${width} px, ${theme}`, ({ page }) => check(page, theme, width));
  }
}

// The interface uses the font of the device, and some are wider than others.
// Some people also set their own spacing (WCAG 1.4.12).
test("every story is drawn well with more space between letters, words and lines", ({ page }) =>
  check(page, "light", 360, () =>
    page.addStyleTag({
      content:
        "* { font-family: 'DejaVu Sans', sans-serif !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; line-height: 1.5 !important; }",
    }),
  ));
