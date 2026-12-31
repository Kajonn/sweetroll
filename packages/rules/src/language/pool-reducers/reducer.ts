import type { EvaluationLimits } from "../evaluate.ts";
import type { DieResult } from "../result.ts";

// A pool reducer turns the dice of one pool into a number, such as
// `keepHighest(4d6, 3)` or `countSuccesses(dice(5, 6), 5)`. A pool without a
// reducer sums its dice.

/** One die chain (a die and the dice a reroll or explosion added to it) with its total. */
export type ChainTotal = { chain: DieResult[]; total: number };

type ReducerBase<K extends string, F extends string> = {
  /** The reducer's `kind` in the expression AST and the dice breakdown. */
  kind: K;
  /** Function names of the grammar that build it; the first is how it renders. */
  functionNames: readonly [F, ...F[]];
  /** A push may reroll some dice of the pool and add the rerolled parts. */
  additive: boolean;
};

/** A reducer that reads a number, such as a keep count or a success threshold. */
export type AmountReducer<K extends string = string, F extends string = string> = ReducerBase<K, F> & {
  argument: "amount";
  amount: { label: string; min: number; max?: (limits: EvaluationLimits) => number };
  /** Where the dice breakdown records the amount. */
  parameter: "keepCount" | "threshold";
  /** The `NdS` suffix that builds the reducer, such as `kh` in `4d6kh3`. */
  shorthand?: string;
  /** Reduces the chains. With `record`, marks discarded dice or successes on them. */
  reduce(chains: ChainTotal[], amount: number, record: boolean): number;
};

/** A reducer that reads a quoted symbol ID of custom die faces. */
export type SymbolReducer<K extends string = string, F extends string = string> = ReducerBase<K, F> & {
  argument: "symbol";
  reduce(dice: DieResult[], symbol: string): number;
};

export type PoolReducer = AmountReducer | SymbolReducer;

export function defineAmountReducer<K extends string, F extends string>(
  reducer: AmountReducer<K, F>,
): AmountReducer<K, F> {
  return reducer;
}

export function defineSymbolReducer<K extends string, F extends string>(
  reducer: SymbolReducer<K, F>,
): SymbolReducer<K, F> {
  return reducer;
}
