import { type ExpressionAstV1 as Ast, parse, renderExpression } from "@sweetroll/rules/formula";

// A roll as a list of things that are added up, which is how people read it.
// What does not fit into the list stays in it as a piece of formula, so every
// roll can be read, changed in one place and written back.

/** A number, or something that gives one, as it is written in a formula. */
export type Amount = number | string;

export type Counted =
  | { readonly kind: "sum" }
  | {
      readonly kind: "keepHighest" | "keepLowest" | "countAtLeast" | "countAtMost" | "countEqual";
      readonly amount: Amount;
    }
  | { readonly kind: "countSymbol"; readonly symbol: string };

export type DiceTerm = {
  readonly kind: "dice";
  readonly less?: true;
  readonly count: Amount;
  readonly die: { readonly sides: Amount } | { readonly dieId: string };
  /** Dice that show this are thrown once more: added to, or in the place of the first. */
  readonly explode?: Amount | "highest";
  readonly reroll?: Amount;
  readonly counted: Counted;
  readonly group?: { readonly id: string; readonly label: string };
};
export type Term =
  | DiceTerm
  | { readonly kind: "value"; readonly less?: true; readonly source: string; readonly times: number }
  | { readonly kind: "number"; readonly value: number }
  /** A number that counts only when something is so. */
  | { readonly kind: "bonus"; readonly less?: true; readonly when: string; readonly amount: number }
  | { readonly kind: "formula"; readonly less?: true; readonly source: string };

function amountOf(ast: Ast): Amount {
  if (ast.kind === "numberLiteral") return ast.value;
  if (ast.kind === "unary" && ast.operator === "-" && ast.operand.kind === "numberLiteral")
    return -ast.operand.value;
  return renderExpression(ast);
}

/** What a roll adds up, or nothing when its formula cannot be read. */
export function readRoll(source: string): Term[] | undefined {
  const parsed = parse(source);
  return parsed.ok ? termsOf(parsed.ast, false) : undefined;
}

function termsOf(ast: Ast, less: boolean): Term[] {
  if (ast.kind === "binary" && ast.operator === "+")
    return [...termsOf(ast.left, less), ...termsOf(ast.right, less)];
  if (ast.kind === "binary" && ast.operator === "-")
    return [...termsOf(ast.left, less), ...termsOf(ast.right, !less)];
  if (ast.kind === "unary" && ast.operator === "-") return termsOf(ast.operand, !less);
  const sign = less ? ({ less: true } as const) : {};
  if (ast.kind === "numberLiteral") return [{ kind: "number", value: less ? -ast.value : ast.value }];
  if (ast.kind === "reference") return [{ kind: "value", ...sign, source: renderExpression(ast), times: 1 }];
  if (ast.kind === "binary" && ast.operator === "*") {
    const [first, second] = [ast.left, ast.right];
    const [number, value] = first.kind === "numberLiteral" ? [first, second] : [second, first];
    if (number.kind === "numberLiteral" && value.kind === "reference")
      return [{ kind: "value", ...sign, source: renderExpression(value), times: number.value }];
  }
  if (ast.kind === "call" && ast.function === "if") {
    const [when, then, otherwise] = ast.arguments;
    const amount = then && amountOf(then);
    if (when && typeof amount === "number" && otherwise && amountOf(otherwise) === 0)
      return [{ kind: "bonus", ...sign, when: renderExpression(when), amount }];
  }
  if (ast.kind === "pool" && ast.source.kind !== "rolled") return [{ ...diceOf(ast), ...sign }];
  return [{ kind: "formula", ...sign, source: renderExpression(ast) }];
}

function diceOf(pool: Extract<Ast, { kind: "pool" }>): DiceTerm {
  const { source, reducer, modifiers, group } = pool;
  if (source.kind === "rolled") throw new Error("Dice that were rolled before are not rolled again.");
  const explode = modifiers.find(({ kind }) => kind === "explode");
  const reroll = modifiers.find(({ kind }) => kind === "rerollOnce")?.face;
  const counted: Counted =
    reducer === undefined
      ? { kind: "sum" }
      : "symbol" in reducer
        ? { kind: "countSymbol", symbol: reducer.symbol }
        : { kind: reducer.kind, amount: amountOf(reducer.amount) };
  return {
    kind: "dice",
    count: amountOf(source.count),
    die: source.kind === "custom" ? { dieId: source.dieId } : { sides: amountOf(source.sides) },
    ...(explode && { explode: explode.face ? amountOf(explode.face) : "highest" }),
    ...(reroll && { reroll: amountOf(reroll) }),
    counted,
    ...(group && { group }),
  };
}

/** Writes the list as a formula. An empty list is a roll that gives nothing. */
export function writeRoll(terms: readonly Term[]): string {
  if (terms.length === 0) return "0";
  return terms.reduce((written, term, index) => {
    const less = term.kind === "number" ? term.value < 0 : term.less === true;
    const text = writeTerm(term);
    if (index === 0) return less ? `-${text}` : text;
    return `${written} ${less ? "-" : "+"} ${text}`;
  }, "");
}

function writeTerm(term: Term): string {
  switch (term.kind) {
    case "number":
      return String(Math.abs(term.value));
    case "value":
      return term.times === 1 ? term.source : `${term.source} * ${term.times}`;
    case "bonus":
      return `if(${term.when}, ${term.amount}, 0)`;
    case "formula":
      return term.less || needsParentheses(term.source) ? `(${term.source})` : term.source;
    default:
      return writeDice(term);
  }
}

/** Whether something else than its own sum would be added up when it stands in a list. */
function needsParentheses(source: string): boolean {
  const parsed = parse(source);
  return !parsed.ok || (parsed.ast.kind === "binary" && !["*", "/", "%"].includes(parsed.ast.operator));
}

const SHORT: Partial<Record<Counted["kind"], string>> = { keepHighest: "kh", keepLowest: "kl" };

function writeDice({ count, die, explode, reroll, counted, group }: DiceTerm): string {
  const plain = typeof count === "number" && "sides" in die && typeof die.sides === "number";
  const changed = explode !== undefined || reroll !== undefined || group !== undefined;
  const short = SHORT[counted.kind];
  if (plain && !changed && count > 0) {
    const dice = `${count === 1 ? "" : count}d${die.sides}`;
    if (counted.kind === "sum") return dice;
    if (short && "amount" in counted && typeof counted.amount === "number" && counted.amount > 0)
      return `${count}d${die.sides}${short}${counted.amount}`;
  }
  let text = `dice(${count}, ${"sides" in die ? die.sides : `"${die.dieId}"`})`;
  if (reroll !== undefined) text = `rerollOnce(${text}, ${reroll})`;
  if (explode !== undefined)
    text = explode === "highest" ? `explode(${text})` : `explode(${text}, ${explode})`;
  if (group) text = `group("${group.id}", ${JSON.stringify(group.label)}, ${text})`;
  if (counted.kind === "sum") return text;
  if (counted.kind === "countSymbol") return `countSymbol(${text}, "${counted.symbol}")`;
  return `${counted.kind === "countAtLeast" ? "countSuccesses" : counted.kind}(${text}, ${counted.amount})`;
}

const MOST_SIDES = 1000;

export type NamedDice = {
  readonly id: string;
  readonly label: string;
  /** Dice with numbers on their sides, and not dice of the system's own. */
  readonly standard: boolean;
  /** How many sides they have, or can have when a formula decides. */
  readonly sides: number;
  readonly modifiers: readonly ("explode" | "rerollOnce")[];
};

/** The named dice of a roll, which its outcomes and its pushes can speak of. */
export function groupsOf(source: string): NamedDice[] {
  const parsed = parse(source);
  if (!parsed.ok) return [];
  const found = new Map<string, NamedDice>();
  const look = (value: unknown): void => {
    if (typeof value !== "object" || value === null) return;
    const node = value as Partial<Extract<Ast, { kind: "pool" }>>;
    if (node.kind === "pool" && node.group && node.source)
      found.set(node.group.id, {
        ...node.group,
        standard: node.source.kind === "dice",
        sides:
          node.source.kind === "dice" && node.source.sides.kind === "numberLiteral"
            ? node.source.sides.value
            : MOST_SIDES,
        modifiers: (node.modifiers ?? []).map(({ kind }) => kind),
      });
    for (const child of Object.values(value)) look(child);
  };
  look(parsed.ast);
  return [...found.values()];
}

/** When an outcome applies. */
export type Condition =
  | { readonly kind: "atLeast" | "atMost" | "exactly"; readonly amount: Amount }
  | { readonly kind: "otherwise" }
  | { readonly kind: "formula"; readonly source: string };

const COMPARISONS = { ">=": "atLeast", "<=": "atMost", "==": "exactly" } as const;

export function readCondition(source: string): Condition {
  const parsed = parse(source);
  if (parsed.ok) {
    const { ast } = parsed;
    if (ast.kind === "booleanLiteral" && ast.value) return { kind: "otherwise" };
    if (ast.kind === "binary" && ast.operator in COMPARISONS) {
      const { left, right, operator } = ast;
      const total = left.kind === "reference" && left.scope === "roll" && left.id === "total";
      if (total && (right.kind === "numberLiteral" || right.kind === "reference" || right.kind === "unary"))
        return { kind: COMPARISONS[operator as keyof typeof COMPARISONS], amount: amountOf(right) };
    }
  }
  return { kind: "formula", source };
}

export function writeCondition(condition: Condition): string {
  switch (condition.kind) {
    case "otherwise":
      return "true";
    case "formula":
      return condition.source;
    default: {
      const sign = { atLeast: ">=", atMost: "<=", exactly: "==" }[condition.kind];
      return `roll.total ${sign} ${condition.amount}`;
    }
  }
}
