import { expect, type Page, test } from "@playwright/test";

const show = async (page: Page, name: string) => {
  await page.goto("/stories.html");
  await page.evaluate((name) => window.storyBook?.show(name, "light"), name);
};

test("a resource changes by a step, by an amount and to a value", async ({ page }) => {
  await show(page, "Resource/Several");
  const less = page.getByRole("button", { name: "Health: 1 less" });
  await less.click();
  await expect(page.getByRole("button", { name: "Health: 11/20. Change" })).toBeVisible();

  await page.getByRole("button", { name: "Health: 11/20. Change" }).click();
  const amount = page.getByRole("textbox", { name: "Amount" });
  await amount.fill("7");
  await amount.press("Enter");
  const value = page.getByRole("button", { name: "Health: 4/20. Change" });
  await expect(value).toBeVisible();
  await expect(amount).toBeHidden();

  await value.click();
  await page.getByRole("button", { name: "Set to this" }).click();
  await expect(page.getByText("Type a number.")).toBeVisible();
  await amount.fill("1");
  await page.getByRole("button", { name: "Set to this" }).click();
  await less.press("Enter");
  await expect(less).toBeDisabled();
  // Nothing is left to take, and whoever moves with the keyboard is still there.
  await expect(less).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Health: 0/20. Change" })).toBeVisible();
});

test("a dialog keeps the focus and gives it back", async ({ page }) => {
  await show(page, "Overlay/Closed");
  const opener = page.getByRole("button", { name: "Change health" });
  await opener.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Ability check" });
  await expect(dialog.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
});

for (const height of [640, 200]) {
  test(`a menu opens inside a screen of ${height} px and closes with a choice`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height });
    await show(page, "Overlay/Menu");
    const button = page.getByRole("button", { name: "More for Rowan" });
    await button.press("Enter");
    const first = page.getByRole("button", { name: "Export" });
    await expect(first).toBeVisible();
    const box = await page.getByRole("list", { name: "More for Rowan" }).boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(360);
    const reach = await first.evaluate((item) => {
      const menu = item.closest("[popover]")?.getBoundingClientRect();
      return menu !== undefined && menu.top >= 0 && menu.bottom <= window.innerHeight;
    });
    expect(reach).toBe(true);
    await page.keyboard.press("Tab");
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(first).toBeHidden();
    await expect(button).toBeFocused();
  });
}
