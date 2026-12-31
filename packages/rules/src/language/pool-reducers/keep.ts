import { defineAmountReducer, type ChainTotal } from "./reducer.ts";

/** Keeps the `amount` chains with the highest (or lowest) totals and marks the others discarded. */
function keep(order: 1 | -1) {
  return (chains: ChainTotal[], amount: number, record: boolean): number => {
    chains.sort((a, b) => order * (b.total - a.total));
    if (record) for (const { chain } of chains.slice(amount)) for (const die of chain) die.kept = false;
    return chains.slice(0, amount).reduce((sum, value) => sum + value.total, 0);
  };
}

const keepCount = {
  label: "keep count",
  min: 0,
  max: (limits: { dicePerRoll: number }) => limits.dicePerRoll,
};

export const keepHighest = defineAmountReducer({
  kind: "keepHighest",
  functionNames: ["keepHighest"],
  additive: false,
  argument: "amount",
  amount: keepCount,
  parameter: "keepCount",
  shorthand: "kh",
  reduce: keep(1),
});

export const keepLowest = defineAmountReducer({
  kind: "keepLowest",
  functionNames: ["keepLowest"],
  additive: false,
  argument: "amount",
  amount: keepCount,
  parameter: "keepCount",
  shorthand: "kl",
  reduce: keep(-1),
});
