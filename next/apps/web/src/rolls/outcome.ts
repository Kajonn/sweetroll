import type { Roll } from "@sweetroll/contracts";
import { formatNumber, texts } from "../i18n/texts.ts";

// What a saved roll came to, in a few words.

const t = texts("outcome", { detail: "{label} {value}" });

/** The named result with the numbers the system shows next to it. */
export function outcomeText({ outcome, details = [] }: Pick<Roll, "outcome" | "details">): string {
  const numbers = details.map(({ label, value }) => t("detail", { label, value }));
  return [outcome?.label, ...numbers].filter(Boolean).join(" · ");
}

/** The total of a roll with what it means, or the cards that were drawn. */
export function cameTo(roll: Pick<Roll, "breakdown" | "total" | "outcome" | "details">): string[] {
  const { cards } = roll.breakdown;
  const said = cards ? cards.drawn.map(({ label }) => label) : [formatNumber(roll.total), outcomeText(roll)];
  return said.filter((text) => text !== "");
}
