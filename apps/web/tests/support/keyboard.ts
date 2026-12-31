import type { Locator, Page } from "@playwright/test";
import { expect } from "./app.ts";

/** What is wrong with where the focus is: it cannot be seen, or something lies over it. */
const focusProblem = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (element === null || element === document.body) return undefined;
    const name = element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 40);
    // The line can be around something in it, such as the round face of a token.
    const isOutlined = [element, ...element.querySelectorAll("*")].some(
      (part) => getComputedStyle(part).outlineStyle !== "none",
    );
    if (!isOutlined && getComputedStyle(element).boxShadow === "none")
      return `The focus on "${name}" cannot be seen.`;
    const { left, top, width, height } = element.getBoundingClientRect();
    const there = document.elementFromPoint(left + width / 2, top + height / 2);
    const label = there?.closest("label");
    if (element.contains(there) || there?.contains(element) || label?.contains(element)) return undefined;
    return `"${name}" has the focus, but <${there?.tagName.toLowerCase()} class="${there?.className}"> lies over it.`;
  });

const focusName = (page: Page) =>
  page.evaluate(() => {
    const { tagName, textContent, ariaLabel } = document.activeElement ?? document.body;
    return `<${tagName.toLowerCase()} ${(ariaLabel ?? textContent ?? "").trim().slice(0, 20)}>`;
  });

/**
 * Moves with Tab until this has the focus, or back with Shift when it comes
 * earlier on the page, as someone without a mouse does. Every stop on the way
 * has to be visible.
 */
export async function tabTo(target: Locator, stops = 60): Promise<void> {
  const page = target.page();
  await expect(target).toBeVisible();
  const reached = () => target.evaluate((element) => element === document.activeElement);
  // Asked at each step, because the app moves the focus as well: to the page that
  // opens, and back from what closes. Firefox does not go round at the end of the page.
  const isEarlier = () =>
    target.evaluate((element) => {
      const now = document.activeElement;
      if (now === null || now === document.body) return false;
      return (now.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    });
  const way = [await focusName(page)];
  while (!(await reached())) {
    if (way.length > stops)
      throw new Error(`Tab did not reach ${target} in ${stops} steps. The way: ${way.join(" ")}`);
    const key = (await isEarlier()) ? "Shift+Tab" : "Tab";
    await page.keyboard.press(key);
    expect(await focusProblem(page)).toBeUndefined();
    way.push(`${key} ${await focusName(page)}`);
  }
}

/** Uses a button or a link with the keyboard. */
export async function press(target: Locator, key: "Enter" | "Space" = "Enter"): Promise<void> {
  await tabTo(target);
  await target.page().keyboard.press(key);
}
