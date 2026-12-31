import { defineSymbolReducer } from "./reducer.ts";

/** Design 6.4: counts a symbol on custom die faces, such as `countSymbol(dice(3, "boost"), "hit")`. */
export const countSymbol = defineSymbolReducer({
  kind: "countSymbol",
  functionNames: ["countSymbol"],
  additive: true,
  argument: "symbol",
  reduce: (dice, symbol) =>
    dice.reduce((sum, die) => {
      const symbols = die.symbols;
      return sum + (symbols && Object.hasOwn(symbols, symbol) ? symbols[symbol]! : 0);
    }, 0),
});
