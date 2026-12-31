import type { ExpressionAstV1 } from "../../package/schema/index.ts";
import type { BindingValue } from "../evaluate.ts";
import { fail, num, type Ctx } from "../evaluate-context.ts";
import type { ExpressionCompileEnv, InferResult } from "../typecheck.ts";

export type CallNode = Extract<ExpressionAstV1, { kind: "call" }>;

/**
 * One function of the rules language, such as `min` or `lookup`. A function is
 * added by writing one of these in its own module and listing it in
 * `registry.ts`; the expression schema, tokenizer and parser read that list.
 */
export type ExpressionFunction<N extends string = string> = {
  name: N;
  /** Accepts a rounding mode, as in `round(x, down)`. */
  roundMode?: true;
  /**
   * Arguments from this index on are alternatives of which exactly one is
   * evaluated, so each may roll the same named dice group.
   */
  branchesFrom?: number;
  /** Checks the arguments and returns the result type; `infer` types an argument. */
  infer(call: CallNode, env: ExpressionCompileEnv, infer: (ast: ExpressionAstV1) => InferResult): InferResult;
  /** Evaluates the call, or records a diagnostic and returns undefined. */
  evaluate(call: CallNode, ctx: Ctx): BindingValue | undefined;
  /** The operation a roll breakdown records for the call; the name by default. */
  operation?(call: CallNode): string;
};

export function diag(code: string, message: string): InferResult {
  return { ok: false, diagnostics: [{ code, path: "", message }] };
}

/** Types a call whose arguments must all be numbers. */
export function numberArguments(call: CallNode, infer: (ast: ExpressionAstV1) => InferResult): InferResult {
  for (const argument of call.arguments) {
    const result = infer(argument);
    if (!result.ok) return result;
    if (result.type !== "number") return diag("invalid_expression", "function arguments must be number");
  }
  return { ok: true, type: "number" };
}

/** Evaluates every argument as a number. */
export function evaluateNumbers(call: CallNode, ctx: Ctx): number[] | undefined {
  const numbers: number[] = [];
  for (const argument of call.arguments) {
    const value = ctx.value(argument);
    if (value === undefined) return undefined;
    const number = num(value);
    if (number === undefined) return fail(ctx, `${call.function} expects numbers`);
    numbers.push(number);
  }
  return numbers;
}
