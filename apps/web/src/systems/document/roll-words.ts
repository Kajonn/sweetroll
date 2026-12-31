import { formatNumber, texts } from "../../i18n/texts.ts";
import type { Action, ActionPlace, GrantedAction, SystemDocument } from "./types.ts";
import { type Amount, type DiceTerm, readCondition, readRoll } from "./roll-terms.ts";
import type { Use } from "./uses.ts";
import { inWords } from "./words.ts";
import { sourceOf } from "./actions.ts";

// Rolls and what follows from them, as people say them at a table.

const t = texts("rollWords", {
  nothing: "Nothing yet",
  times: "{count} × {die}",
  dice: "{count}{die}",
  highest: "highest {amount} of {dice}",
  lowest: "lowest {amount} of {dice}",
  atLeast: "how many of {dice} show {amount} or more",
  atMost: "how many of {dice} show {amount} or less",
  equal: "how many of {dice} show {amount}",
  symbol: "how many {symbol} on {dice}",
  explode: "{dice} (again on {face})",
  explodeHighest: "{dice} (again on the highest)",
  reroll: "{dice} ({face} once more)",
  plus: "{words} + {next}",
  minus: "{words} − {next}",
  less: "−{words}",
  scaled: "{name} × {times}",
  bonus: "{amount} if {when}",
  total: "{amount} or more",
  most: "{amount} or less",
  exactly: "Exactly {amount}",
  otherwise: "Everything else",
  adds: "{name} +{amount}",
  takes: "{name} −{amount}",
  resets: "{name} starts again",
  draw: { one: "Draw {count} card from {deck}", other: "Draw {count} cards from {deck}" },
  shuffle: "Shuffle {deck}",
  text: "Shows a text",
});

type Say = (source: string) => string;
const amountInWords = (amount: Amount, say: Say): string =>
  typeof amount === "number" ? formatNumber(amount) : say(amount);

function diceInWords(document: SystemDocument, { count, die, explode, reroll, counted }: DiceTerm, say: Say) {
  const own = "dieId" in die ? document.dice?.find(({ id }) => id === die.dieId)?.label : undefined;
  const name = "dieId" in die ? (own ?? die.dieId) : `d${amountInWords(die.sides, say)}`;
  let dice: string;
  if (count === 1) dice = name;
  else if (typeof count === "number" && !("dieId" in die)) dice = t("dice", { count, die: name });
  else dice = t("times", { count: amountInWords(count, say), die: name });
  if (reroll !== undefined) dice = t("reroll", { dice, face: amountInWords(reroll, say) });
  if (explode === "highest") dice = t("explodeHighest", { dice });
  else if (explode !== undefined) dice = t("explode", { dice, face: amountInWords(explode, say) });
  if (counted.kind === "sum") return dice;
  if (counted.kind === "countSymbol") return t("symbol", { dice, symbol: counted.symbol });
  const amount = amountInWords(counted.amount, say);
  const names = {
    keepHighest: "highest",
    keepLowest: "lowest",
    countAtLeast: "atLeast",
    countAtMost: "atMost",
    countEqual: "equal",
  } as const;
  return t(names[counted.kind], { dice, amount });
}

/** What is rolled, such as "2d6 + Might". A formula that cannot be read is shown as it is. */
export function rollInWords(document: SystemDocument, use: Use, source: string): string {
  const terms = readRoll(source);
  if (terms === undefined) return source;
  const say: Say = (part) => inWords(document, use, part);
  return terms.reduce((words, term) => {
    const less = term.kind === "number" ? term.value < 0 : term.less === true;
    let next: string;
    if (term.kind === "dice") next = diceInWords(document, term, say);
    else if (term.kind === "number") next = formatNumber(Math.abs(term.value));
    else if (term.kind === "value" && term.times !== 1)
      next = t("scaled", { name: say(term.source), times: formatNumber(term.times) });
    else if (term.kind === "bonus")
      next = t("bonus", { amount: formatNumber(term.amount), when: say(term.when) });
    else next = say(term.source);
    if (words === "") return less ? t("less", { words: next }) : next;
    return t(less ? "minus" : "plus", { words, next });
  }, "");
}

/** When an outcome applies, such as "10 or more". */
export function conditionInWords(document: SystemDocument, use: Use, source: string): string {
  const condition = readCondition(source);
  if (condition.kind === "otherwise") return t("otherwise");
  if (condition.kind === "formula") return inWords(document, use, source);
  const amount = amountInWords(condition.amount, (part) => inWords(document, use, part));
  return t(({ atLeast: "total", atMost: "most", exactly: "exactly" } as const)[condition.kind], { amount });
}

/** What pressing an action does, in a few words. */
export function actionInWords(
  document: SystemDocument,
  action: Action | GrantedAction,
  templateId?: string,
): string {
  const place: ActionPlace = { templateId, actionId: action.id };
  const fields = [...document.templates.filter(({ id }) => id === templateId), ...document.entities].flatMap(
    ({ fields }) => fields,
  );
  const step = ({
    resourceId,
    operation,
  }: Omit<Extract<Action, { kind: "resourceBump" }>, "kind" | "id" | "label">) => {
    const name = fields.find(({ id }) => id === resourceId)?.label ?? resourceId;
    if (operation.kind === "reset") return t("resets", { name });
    const amount = formatNumber(Math.abs(operation.amount));
    return t(operation.amount < 0 ? "takes" : "adds", { name, amount });
  };
  if ("nominal" in action && action.nominal) return t("text");
  switch (action.kind) {
    case "roll":
      return rollInWords(document, { kind: "roll", ...place }, sourceOf(document, place));
    case "resourceBump":
      return step(action);
    case "resourceBatch":
      return action.steps.map(step).join(", ");
    default: {
      const deck = document.decks?.find(({ id }) => id === action.deckId)?.label ?? action.deckId;
      return action.kind === "draw" ? t("draw", { count: action.count, deck }) : t("shuffle", { deck });
    }
  }
}
