import { count, countWhere, maxOf, sum, sumWhere } from "./aggregates.ts";
import type { ExpressionFunction } from "./function.ts";
import { has, ifFunction } from "./logic.ts";
import { lookup, lookupBand } from "./lookup.ts";
import { abs, ceil, floor, max, min, round } from "./math.ts";

/** Every function of the rules language. The expression schema lists their names in this order. */
export const EXPRESSION_FUNCTIONS = [
  min,
  max,
  round,
  floor,
  ceil,
  abs,
  ifFunction,
  has,
  lookup,
  lookupBand,
  sum,
  count,
  sumWhere,
  countWhere,
  maxOf,
] as const;

export type ExpressionFunctionName = (typeof EXPRESSION_FUNCTIONS)[number]["name"];

type Names<T extends readonly unknown[]> = {
  -readonly [K in keyof T]: T[K] extends { name: infer N } ? N : never;
};

export const EXPRESSION_FUNCTION_NAMES = EXPRESSION_FUNCTIONS.map((fn) => fn.name) as Names<
  typeof EXPRESSION_FUNCTIONS
>;

const byName: ReadonlyMap<string, ExpressionFunction> = new Map(
  EXPRESSION_FUNCTIONS.map((fn) => [fn.name, fn]),
);

export function expressionFunction(name: string): ExpressionFunction | undefined {
  return byName.get(name);
}
