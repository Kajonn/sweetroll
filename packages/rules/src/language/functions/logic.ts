import { fail } from "../evaluate-context.ts";
import type { FieldBindingType } from "../typecheck.ts";
import { diag, type ExpressionFunction } from "./function.ts";

/** `if(condition, then, otherwise)`: only the chosen branch is evaluated. */
export const ifFunction: ExpressionFunction<"if"> = {
  name: "if",
  branchesFrom: 1,
  infer(call, _env, infer) {
    if (call.arguments.length !== 3) return diag("invalid_expression", "if expects 3 arguments");
    const types: FieldBindingType[] = [];
    for (const argument of call.arguments) {
      const result = infer(argument);
      if (!result.ok) return result;
      types.push(result.type);
    }
    const [condition, then, otherwise] = types;
    return condition === "boolean" && then === otherwise && then !== "choiceSet"
      ? { ok: true, type: then! }
      : diag("invalid_expression", "if expects a boolean condition and two branches of the same scalar type");
  },
  evaluate(call, ctx) {
    const condition = ctx.value(call.arguments[0]!);
    if (condition === undefined) return undefined;
    if (typeof condition !== "boolean") return fail(ctx, "if expects a boolean condition");
    return ctx.value(call.arguments[condition ? 1 : 2]!);
  },
};

/** `has(choices, "option")`: whether a multi-choice value includes an option. */
export const has: ExpressionFunction<"has"> = {
  name: "has",
  infer(call, _env, infer) {
    if (call.arguments.length !== 2) return diag("invalid_expression", "has expects 2 arguments");
    const types: FieldBindingType[] = [];
    for (const argument of call.arguments) {
      const result = infer(argument);
      if (!result.ok) return result;
      types.push(result.type);
    }
    return types[0] === "choiceSet" && call.arguments[1]?.kind === "stringLiteral"
      ? { ok: true, type: "boolean" }
      : diag("invalid_expression", "has expects a multi-choice field and a quoted option ID");
  },
  evaluate(call, ctx) {
    const choices = ctx.value(call.arguments[0]!);
    if (choices === undefined) return undefined;
    const option = ctx.value(call.arguments[1]!);
    if (option === undefined) return undefined;
    if (!Array.isArray(choices) || typeof option !== "string")
      return fail(ctx, "has expects a multi-choice field and option ID");
    return choices.includes(option);
  },
};
