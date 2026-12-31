import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect } from "./app.ts";
import { HEIGHTS, WIDTHS } from "./layout.ts";

// The app takes the font of the device. Pictures that are compared need the
// same one everywhere, so the tests bring it.
const FONT = import.meta.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2");

const STYLE = `
  @font-face {
    font-family: "Picture font";
    font-weight: 100 900;
    src: url(data:font/woff2;base64,${readFileSync(new URL(FONT)).toString("base64")});
  }
  :root { --font: "Picture font"; --font-heading: "Picture font"; --font-code: "Picture font"; }
  * { caret-color: transparent !important; }
`;

/**
 * Compares what is drawn with the pictures that are kept of it, one for each
 * width. What is different every time is covered. The kept ones are made with
 * the Chromium that Playwright downloads: another build spaces letters in
 * another way, and more of a picture is different then than is allowed.
 */
export async function expectAsKept(page: Page, name: string, covered: Locator[] = []): Promise<void> {
  await page.addStyleTag({ content: STYLE });
  await page.mouse.move(0, 0);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHTS[width] });
    await page.evaluate(async () => {
      await document.fonts.load('400 16px "Picture font"');
      await document.fonts.ready;
    });
    await expect(page).toHaveScreenshot(`${name}-${width}.png`, {
      animations: "disabled",
      // Another version of the browser smooths letters in another way.
      maxDiffPixelRatio: 0.002,
      mask: covered,
    });
  }
}
