import type { DieResult, RollBreakdown } from "./result.ts";
import type { ExpressionAstV1 } from "../package/schema/index.ts";
import type {
  BindingValue,
  EvaluationBinding,
  EvaluationBindings,
  EvaluationLimits,
  PoolDraw,
  RuntimeDiagnostic,
} from "./evaluate.ts";

// State shared by the evaluator and its node handlers during one evaluation.

export type Ctx = {
  bindings: EvaluationBindings;
  bindingTrace: EvaluationBinding[];
  limits: EvaluationLimits;
  draw: PoolDraw;
  dice: DieResult[];
  diagnostics: RuntimeDiagnostic[];
  expression: string;
  nodeIds: Map<ExpressionAstV1, string>;
  evaluatedNodes: Set<ExpressionAstV1>;
  breakdown: RollBreakdown | undefined;
  pools: Map<string, { total: number; chains: DieResult[][] }>;
  /** Evaluates a child node in this context. */
  value: (node: ExpressionAstV1) => BindingValue | undefined;
};

export function fail(ctx: Ctx, message: string): undefined {
  ctx.diagnostics.push({ code: "arithmetic_failure", path: ctx.expression, message });
  return undefined;
}

export function budgetExceeded(ctx: Ctx, message: string): undefined {
  ctx.diagnostics.push({ code: "budget_exceeded", path: ctx.expression, message });
  return undefined;
}

export function num(v: BindingValue): number | undefined {
  return typeof v === "number" ? v : undefined;
}

export function bool(v: BindingValue): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

export function integer(
  node: ExpressionAstV1,
  ctx: Ctx,
  name: string,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number | undefined {
  const value = ctx.value(node);
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    if (max !== Number.MAX_SAFE_INTEGER)
      return fail(ctx, `the ${name} must be a whole number from ${min} to ${max}`);
    if (min !== -Number.MAX_SAFE_INTEGER)
      return fail(ctx, `the ${name} must be a whole number and at least ${min}`);
    return fail(ctx, `the ${name} must be a whole number`);
  }
  return value;
}
