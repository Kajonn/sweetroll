import { countAtLeast, countAtMost, countEqual } from "./count.ts";
import { keepHighest, keepLowest } from "./keep.ts";
import type { PoolReducer } from "./reducer.ts";
import { countSymbol } from "./symbol.ts";

/** Reducers that read a number. The expression schema lists their kinds in this order. */
export const AMOUNT_REDUCERS = [keepHighest, keepLowest, countAtLeast, countAtMost, countEqual] as const;
/** Reducers that read a symbol ID. */
export const SYMBOL_REDUCERS = [countSymbol] as const;
export const POOL_REDUCERS = [...AMOUNT_REDUCERS, ...SYMBOL_REDUCERS] as const;
type DefinedReducer = (typeof POOL_REDUCERS)[number];

type Kinds<T extends readonly unknown[]> = {
  -readonly [K in keyof T]: T[K] extends { kind: infer N } ? N : never;
};
export const AMOUNT_REDUCER_KINDS = AMOUNT_REDUCERS.map((reducer) => reducer.kind) as Kinds<
  typeof AMOUNT_REDUCERS
>;
export const SYMBOL_REDUCER_KINDS = SYMBOL_REDUCERS.map((reducer) => reducer.kind) as Kinds<
  typeof SYMBOL_REDUCERS
>;
export type AmountReducerKind = (typeof AMOUNT_REDUCER_KINDS)[number];
export type PoolReducerKind = AmountReducerKind | (typeof SYMBOL_REDUCER_KINDS)[number];

export type PoolReducerFunctionName = DefinedReducer["functionNames"][number];

/** Every grammar function that builds a reducer, aliases included. */
export const POOL_REDUCER_FUNCTION_NAMES: readonly PoolReducerFunctionName[] = POOL_REDUCERS.flatMap(
  (reducer): readonly PoolReducerFunctionName[] => reducer.functionNames,
);

const byKind: ReadonlyMap<string, DefinedReducer> = new Map(
  POOL_REDUCERS.map((reducer) => [reducer.kind, reducer]),
);
const byFunction: ReadonlyMap<string, DefinedReducer> = new Map(
  POOL_REDUCERS.flatMap((reducer) =>
    reducer.functionNames.map((name): [string, DefinedReducer] => [name, reducer]),
  ),
);

/** The reducer of an AST `reducer.kind`. */
export function poolReducer(kind: PoolReducerKind): PoolReducer {
  return byKind.get(kind)!;
}

export function isPoolReducerFunction(name: string): name is PoolReducerFunctionName {
  return byFunction.has(name);
}

/** The reducer a grammar function builds, such as `countAtLeast` for `countSuccesses`. */
export function poolReducerForFunction(name: PoolReducerFunctionName): DefinedReducer {
  return byFunction.get(name)!;
}
