import { expect, test } from "@playwright/test";

test("this browser computes the kept throws exactly as every other one", async ({ page }) => {
  await page.goto("/stories.html");
  await page.evaluate(() => window.storyBook?.show("Dice/As in every browser", "light"));
  const throws = page.getByRole("listitem");
  await expect(throws).toHaveCount(8, { timeout: 15_000 });
  for (const text of await throws.allTextContents()) expect(text).toMatch(/: the same$/);
});
