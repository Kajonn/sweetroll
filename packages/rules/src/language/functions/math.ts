import { fail, num } from "../evaluate-context.ts";
import { diag, evaluateNumbers, numberArguments, type ExpressionFunction } from "./function.ts";

function extremum<N extends "min" | "max">(
  name: N,
  pick: (...values: number[]) => number,
): ExpressionFunction<N> {
  return {
    name,
    infer(call, _env, infer) {
      const count = call.arguments.length;
      if (count < 2 || count > 8) return diag("invalid_expression", `${name} expects 2 to 8 arguments`);
      return numberArguments(call, infer);
    },
    evaluate(call, ctx) {
      const numbers = evaluateNumbers(call, ctx);
      return numbers === undefined ? undefined : pick(...numbers);
    },
  };
}

function unary<N extends "floor" | "ceil" | "abs">(
  name: N,
  apply: (value: number) => number,
): ExpressionFunction<N> {
  return {
    name,
    infer(call, _env, infer) {
      if (call.arguments.length !== 1) return diag("invalid_expression", `${name} expects 1 argument`);
      return numberArguments(call, infer);
    },
    evaluate(call, ctx) {
      const numbers = evaluateNumbers(call, ctx);
      return numbers === undefined ? undefined : apply(numbers[0]!);
    },
  };
}

export const min = extremum("min", Math.min);
export const max = extremum("max", Math.max);
export const floor = unary("floor", Math.floor);
export const ceil = unary("ceil", Math.ceil);
export const abs = unary("abs", Math.abs);

/** Rounds to the nearest integer, or down or up with a rounding mode. */
export const round: ExpressionFunction<"round"> = {
  name: "round",
  roundMode: true,
  infer(call, _env, infer) {
    const count = call.arguments.length;
    if (count === 0 || count > 2) return diag("invalid_expression", "round expects 1 or 2 arguments");
    return numberArguments(call, infer);
  },
  evaluate(call, ctx) {
    const value = ctx.value(call.arguments[0]!);
    if (value === undefined) return undefined;
    const number = num(value);
    if (number === undefined) return fail(ctx, "round expects a number");
    const mode = call.roundMode ?? "nearest";
    if (mode === "up") return Math.ceil(number);
    if (mode === "down") return Math.floor(number);
    return Math.round(number);
  },
  operation: (call) => `round_${call.roundMode ?? "nearest"}`,
};
