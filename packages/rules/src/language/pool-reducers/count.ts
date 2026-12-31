import { defineAmountReducer, type ChainTotal } from "./reducer.ts";

/** Counts the chains whose total passes the test and marks each chain's dice as a success or not. */
function count(test: (total: number, threshold: number) => boolean) {
  return (chains: ChainTotal[], threshold: number, record: boolean): number => {
    let successes = 0;
    for (const { chain, total } of chains) {
      const success = test(total, threshold);
      if (success) successes++;
      if (record) for (const die of chain) die.success = success;
    }
    return successes;
  };
}

const threshold = { label: "success threshold", min: -Number.MAX_SAFE_INTEGER };

export const countAtLeast = defineAmountReducer({
  kind: "countAtLeast",
  functionNames: ["countSuccesses", "countAtLeast"],
  additive: true,
  argument: "amount",
  amount: threshold,
  parameter: "threshold",
  reduce: count((total, at) => total >= at),
});

export const countAtMost = defineAmountReducer({
  kind: "countAtMost",
  functionNames: ["countAtMost"],
  additive: true,
  argument: "amount",
  amount: threshold,
  parameter: "threshold",
  reduce: count((total, at) => total <= at),
});

export const countEqual = defineAmountReducer({
  kind: "countEqual",
  functionNames: ["countEqual"],
  additive: true,
  argument: "amount",
  amount: threshold,
  parameter: "threshold",
  reduce: count((total, at) => total === at),
});
