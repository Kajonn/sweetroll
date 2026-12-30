import type { Roll } from "@sweetroll/contracts";
import type { ShownDie } from "../design/Roll.tsx";
import { isEmpty, valueText } from "../fields/values.ts";
import { formatNumber, texts } from "../i18n/texts.ts";

// A saved roll in words. The numbers are all from the server; nothing is
// counted again here.

const t = texts("rollWords", {
  keepHighest: "highest {count}",
  keepLowest: "lowest {count}",
  countAtLeast: "how many show {count} or more",
  countAtMost: "how many show {count} or less",
  countEqual: "how many show {count}",
  countSymbol: "how many show {symbol}",
  explode: "exploding",
  rerollOnce: "rerolled once",
  rerolled: "{face}, rerolled from {before}",
  exploded: "{face}, from an explosion",
  success: "{face}, a success",
  dropped: "{face}, not counted",
  group: "{count}d{sides}",
  special: "{count} × {label}",
  used: "{label} {value}",
  detail: "{label} {value}",
});

type Die = Roll["dice"][number];
type Group = Roll["breakdown"]["groups"][number];
type Binding = Roll["bindings"][number];
/** The names on the sheet of what a roll reads. */
export type Names = ReadonlyMap<string, string>;

export function faceOf({ value, faceLabel, symbols = {} }: Die): string {
  if (faceLabel !== undefined) return faceLabel;
  const shown = Object.entries(symbols).map(([name, count]) => (count > 1 ? `${count} ${name}` : name));
  return shown.length > 0 ? shown.join(", ") : formatNumber(value);
}

export const shownDice = ({ dice }: Pick<Roll, "dice">): ShownDie[] =>
  dice.map((die) => (die.kept ? { face: faceOf(die) } : { face: faceOf(die), dropped: true }));

/** The named result with the numbers the system shows next to it. */
export function outcomeText({ outcome, details = [] }: Pick<Roll, "outcome" | "details">): string {
  const numbers = details.map(({ label, value }) => t("detail", { label, value }));
  return [outcome?.label, ...numbers].filter(Boolean).join(" · ");
}

const KEY: Readonly<Record<Binding["scope"], string>> = {
  fields: "",
  inputs: "input:",
  item: "item:",
  aggregates: "",
  target: "",
  opposed: "",
};
export const nameKey = (scope: Binding["scope"], id: string): string => `${KEY[scope]}${id}`;

/** What the roll read from the sheet, the choices before it and whom it was against. */
export function usedValues({ bindings }: Pick<Roll, "bindings">, names: Names): string[] {
  return bindings.flatMap(({ scope, definitionId, value }) => {
    const label = names.get(nameKey(scope, definitionId));
    if (label === undefined || isEmpty(value) || value === 0 || value === false) return [];
    return value === true ? label : t("used", { label, value: valueText({}, value) });
  });
}

export type GroupWords = {
  readonly id: string;
  readonly name: string;
  readonly total: number;
  readonly dice: string[];
};

export function groupWords({ breakdown, dice }: Pick<Roll, "breakdown" | "dice">): GroupWords[] {
  const known = new Map(dice.map((die) => [die.id, die]));
  return breakdown.groups.map((group) => ({
    id: group.id,
    name: [groupName(group), ...howCounted(group)].join(", "),
    total: group.total,
    dice: group.diceIds.flatMap((id) => {
      const die = known.get(id);
      return die ? dieWords(die, known) : [];
    }),
  }));
}

/** What the rules call a group that a system gave no name. */
const UNNAMED = "Dice";

function groupName({ label, count, sides, dieId }: Group): string {
  if (dieId !== undefined) return t("special", { count, label });
  const dice = t("group", { count, sides });
  return label === UNNAMED ? dice : `${label} (${dice})`;
}

function howCounted(group: Group): string[] {
  const { operation, keepCount = 1, threshold = 0, symbol = "", modifiers = [] } = group;
  const more = modifiers.map((modifier) => t(modifier));
  switch (operation) {
    case "sum":
      return more;
    case "countSymbol":
      return [t(operation, { symbol }), ...more];
    case "keepHighest":
    case "keepLowest":
      return [t(operation, { count: keepCount }), ...more];
    default:
      return [t(operation, { count: threshold }), ...more];
  }
}

function dieWords(die: Die, known: ReadonlyMap<Die["id"], Die>): string {
  const face = faceOf(die);
  const before = die.rerolledFrom === undefined ? undefined : known.get(die.rerolledFrom);
  if (before) return t("rerolled", { face, before: faceOf(before) });
  if (die.explodedFrom !== undefined) return t("exploded", { face });
  if (!die.kept) return t("dropped", { face });
  return die.success ? t("success", { face }) : face;
}
