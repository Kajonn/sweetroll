import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import type axe from "axe-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

/** The widths of a phone, a tablet and a computer. */
export const WIDTHS = [360, 768, 1280] as const;
export const THEMES = ["light", "dark"] as const;
export type Width = (typeof WIDTHS)[number];
export type Theme = (typeof THEMES)[number];
export const HEIGHTS: Record<Width, number> = { 360: 640, 768: 1024, 1280: 800 };

const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

export const loadAxe = (page: Page) => page.evaluate(axeSource);

/**
 * What is wrong with the way a page is drawn: something wider than its place,
 * a word broken in the middle, a control too small for a finger, or a name that
 * only the app itself uses. Text that a person wrote may break; what this looks
 * at are the words of the interface.
 */
export function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const TARGET = 44;
    const problems: string[] = [];
    const name = (element: Element) =>
      `<${element.tagName.toLowerCase()}> "${(element.getAttribute("aria-label") ?? element.textContent ?? "").trim().slice(0, 40)}"`;
    const shown = (element: Element) =>
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });

    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width)
      problems.push(
        `The page is ${document.documentElement.scrollWidth} px wide on a screen of ${width} px.`,
      );

    // While a dialog is open, the rest of the page is out of reach.
    const root = document.querySelector("dialog:modal") ?? document.body;
    for (const element of root.querySelectorAll("*")) {
      if (!shown(element) || element instanceof SVGElement) continue;
      const style = getComputedStyle(element);
      const hiddenText = style.clipPath !== "none";
      if (
        !hiddenText &&
        // A long value is read by moving through it.
        !element.matches("input") &&
        style.display !== "inline" &&
        !["auto", "scroll"].includes(style.overflowX) &&
        style.textOverflow !== "ellipsis" &&
        // What hangs over an edge on purpose, such as the name under a token, is looked at by itself.
        ![...element.children].some((child) => getComputedStyle(child).position === "absolute") &&
        element.scrollWidth > element.clientWidth + 1
      )
        problems.push(`${name(element)} holds ${element.scrollWidth} px in ${element.clientWidth} px.`);

      if (
        element.matches("button, input, select, textarea, summary, a[href], [role=button]") &&
        !hiddenText
      ) {
        const area = element.closest("label") ?? element;
        const box = area.getBoundingClientRect();
        const inText = element.matches("a") && style.display === "inline";
        if (!inText && (box.width < TARGET - 0.5 || box.height < TARGET - 0.5))
          problems.push(`${name(element)} is ${Math.round(box.width)} × ${Math.round(box.height)} px.`);
      }
    }

    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const asksForThem = localStorage.getItem("sweetroll.debug") === "on";
    const internal = /\b[a-z0-9]+(?:_[a-z0-9]+)+\b|\b[0-9a-f]{8}-[0-9a-f]{4}-/i;
    for (let node = texts.nextNode(); node !== null; node = texts.nextNode()) {
      if (node.parentElement === null || !shown(node.parentElement)) continue;
      if (node.parentElement.closest("script, style, code") !== null) continue;
      if (!asksForThem && internal.test(node.textContent ?? ""))
        problems.push(`"${node.textContent}" is a name for the app.`);
      if (node.parentElement.closest("option") !== null) continue;
      for (const word of (node.textContent ?? "").matchAll(/[\p{L}\p{N}]+/gu)) {
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        if (lines.size > 1) problems.push(`"${word[0]}" is broken over ${lines.size} lines.`);
      }
    }
    return problems;
  });
}

/** Broken accessibility rules of WCAG 2.2, levels A and AA. */
export function accessibilityProblems(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"],
      // `layoutProblems` asks for larger targets, and what lies under the fixed bars is in reach by scrolling.
      rules: { "target-size": { enabled: false } },
      resultTypes: ["violations"],
    });
    return violations.flatMap(({ id, nodes }) =>
      nodes.map(({ html, failureSummary }) => `${id}: ${html.slice(0, 120)} ${failureSummary ?? ""}`),
    );
  });
}

/** Text that is hard to read in the other theme, on the page as it is now. */
export function contrastInOtherTheme(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const root = document.documentElement;
    const { theme = "light" } = root.dataset;
    const other = theme === "light" ? "dark" : "light";
    // The page allows no styles in elements.
    const still = new CSSStyleSheet();
    still.replaceSync("* { transition: none !important; }");
    document.adoptedStyleSheets.push(still);
    root.dataset.theme = other;
    const { violations } = await window.axe.run(document, {
      runOnly: { type: "rule", values: ["color-contrast"] },
      resultTypes: ["violations"],
    });
    root.dataset.theme = theme;
    document.adoptedStyleSheets.pop();
    return violations.flatMap(({ nodes }) =>
      nodes.map(({ html, failureSummary }) => `${other}: ${html.slice(0, 120)} ${failureSummary ?? ""}`),
    );
  });
}
