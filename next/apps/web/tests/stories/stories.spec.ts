import { expect, test } from "@playwright/test";
import {
  accessibilityProblems,
  HEIGHTS,
  layoutProblems,
  loadAxe,
  THEMES,
  WIDTHS,
} from "../support/layout.ts";

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`every story is drawn well at ${width} px, ${theme}`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      await page.setViewportSize({ width, height: HEIGHTS[width] });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/stories.html");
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
    });
  }
}
