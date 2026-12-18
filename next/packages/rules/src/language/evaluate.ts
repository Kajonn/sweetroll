import type { CustomDie } from "../package/schema/dice.ts";
import type { DieResult, RollBreakdown } from "./result.ts";
export type { DieResult, RollBreakdown } from "./result.ts";
import {
  aggregateCall,
  aggregateKey,
  aggregateValue,
  isAggregate,
  literalId,
  lookupValue,
  type AggregateEntry,
  type RulesDataset,
} from "./data.ts";
import { referenceKey } from "./typecheck.ts";
import { children } from "./groups.ts";
import type { CompiledExpressionV1, ExpressionAstV1, ScalarValue } from "../package/schema/index.ts";
import { PACKAGE_LIMITS } from "../package/limits.ts";
import { renderExpression } from "./render.ts";
import { bool, fail, num, type Ctx } from "./evaluate-context.ts";
import { evalPool, groupId } from "./evaluate-pool.ts";

export type Rng = () => number;

export type BindingValue = ScalarValue | string[];

export type EvaluationBindings = {
  fields: Record<string, BindingValue>;
  inputs: Record<string, BindingValue>;
  item?: Record<string, BindingValue>;
  target?: Record<string, BindingValue>;
  opposed?: Record<string, BindingValue>;
  /** Outcome expressions: values of the finished roll (`roll.total`). */
  roll?: Record<string, BindingValue>;
  /** Outcome expressions: the finished roll's named groups, for rolled("group"). */
  rolled?: RolledPools;
  dice?: readonly CustomDie[] | undefined;
  datasets?: readonly RulesDataset[];
  slotEntries?: (slot: string) => readonly AggregateEntry[];
  aggregates?: Record<string, BindingValue>;
};

export type EvaluationBinding = {
  scope: "fields" | "inputs" | "item" | "aggregates" | "target" | "opposed";
  definitionId: string;
  value: BindingValue;
};

export type EvaluationLimits = {
  dicePerRoll: number;
  sidesPerDie: number;
};

export type RuntimeDiagnostic = {
  code: "arithmetic_failure" | "budget_exceeded";
  path: string;
  message: string;
};

export type RollResult = { total: number; dice: DieResult[]; expression: string; breakdown: RollBreakdown };

/** Dice of the named groups a roll drew, kept in memory for outcome expressions; never stored. */
export type RolledPools = ReadonlyMap<string, { total: number; chains: DieResult[][] }>;

export type EvalResult =
  | {
      ok: true;
      roll: RollResult | null;
      result: ScalarValue;
      diagnostics: RuntimeDiagnostic[];
      bindings: EvaluationBinding[];
      rolled: RolledPools;
    }
  | { ok: false; diagnostics: RuntimeDiagnostic[] };

export type PoolDraw = (id: string, chainId: string, sides: number, groupId: string) => number;

function evalNode(node: ExpressionAstV1, ctx: Ctx): BindingValue | undefined {
  const value = evalValueNode(node, ctx);
  if (typeof value === "number" && !Number.isFinite(value))
    return fail(ctx, "expression produced a non-finite number");
  if (value !== undefined && ctx.breakdown !== undefined) {
    ctx.evaluatedNodes.add(node);
    ctx.breakdown.terms.push({
      id: ctx.nodeIds.get(node)!,
      operation:
        node.kind === "binary" || node.kind === "unary"
          ? node.operator
          : node.kind === "call"
            ? node.function === "round"
              ? `round_${node.roundMode ?? "nearest"}`
              : node.function
            : node.kind === "pool"
              ? (node.reducer?.kind ?? (node.source.kind === "rolled" ? "rolled" : "sum"))
              : node.kind === "reference"
                ? "binding"
                : node.kind.endsWith("Literal")
                  ? "literal"
                  : node.kind,
      operandIds: children(node)
        .filter((child) => ctx.evaluatedNodes.has(child))
        .map((child) => ctx.nodeIds.get(child)!),
      value,
      ...(node.kind === "pool" && {
        groupId: groupId(node, ctx),
        ...(node.reducer?.kind === "countSymbol" && { symbol: node.reducer.symbol }),
        ...(node.source.kind === "rolled" && { reused: true as const }),
      }),
    });
  }
  return value;
}

function evalValueNode(node: ExpressionAstV1, ctx: Ctx): BindingValue | undefined {
  switch (node.kind) {
    case "numberLiteral":
      return node.value;
    case "stringLiteral":
      return node.value;
    case "booleanLiteral":
      return node.value;
    case "reference": {
      const key = referenceKey(node);
      const scope = ctx.bindings[node.scope] ?? {};
      const val = Object.hasOwn(scope, key) ? scope[key] : undefined;
      if (val === undefined) return fail(ctx, `missing reference ${node.scope}.${key}`);
      // `roll.*` is the roll itself, not an input to it, so it is not traced.
      if (node.scope !== "roll") ctx.bindingTrace.push({ scope: node.scope, definitionId: key, value: val });
      return val;
    }
    case "unary": {
      const v = evalNode(node.operand, ctx);
      if (v === undefined) return undefined;
      if (node.operator === "-") {
        const n = num(v);
        if (n === undefined) return fail(ctx, "unary '-' expects a number");
        return -n;
      }
      const b = bool(v);
      if (b === undefined) return fail(ctx, "unary '!' expects a boolean");
      return !b;
    }
    // biome-ignore lint/suspicious/noFallthroughSwitchClause: the operator switch inside returns for every operator.
    case "binary": {
      const op = node.operator;
      if (op === "&&" || op === "||") {
        const l = evalNode(node.left, ctx);
        if (l === undefined) return undefined;
        const lb = bool(l);
        if (lb === undefined) return fail(ctx, `'${op}' expects booleans`);
        if (op === "&&" && !lb) return false;
        if (op === "||" && lb) return true;
        const r = evalNode(node.right, ctx);
        if (r === undefined) return undefined;
        const rb = bool(r);
        if (rb === undefined) return fail(ctx, `'${op}' expects booleans`);
        return rb;
      }
      const l = evalNode(node.left, ctx);
      if (l === undefined) return undefined;
      const r = evalNode(node.right, ctx);
      if (r === undefined) return undefined;
      switch (op) {
        case "+": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'+' expects numbers");
          return ln + rn;
        }
        case "-": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'-' expects numbers");
          return ln - rn;
        }
        case "*": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'*' expects numbers");
          return ln * rn;
        }
        case "/":
        case "%": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, `'${op}' expects numbers`);
          if (rn === 0) return fail(ctx, op === "/" ? "division by zero" : "remainder by zero");
          return op === "/" ? ln / rn : ln % rn;
        }
        case "<": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'<' expects numbers");
          return ln < rn;
        }
        case "<=": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'<=' expects numbers");
          return ln <= rn;
        }
        case ">": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'>' expects numbers");
          return ln > rn;
        }
        case ">=": {
          const ln = num(l);
          const rn = num(r);
          if (ln === undefined || rn === undefined) return fail(ctx, "'>=' expects numbers");
          return ln >= rn;
        }
        case "==":
          return l === r;
        case "!=":
          return !(l === r);
      }
    }
    // biome-ignore lint/suspicious/noFallthroughSwitchClause: the function switch inside returns for every function.
    case "call": {
      if (node.function === "lookup" || node.function === "lookupBand") {
        const dataset = ctx.bindings.datasets?.find((table) => table.id === literalId(node.arguments[0]));
        const column = literalId(node.arguments[2]);
        if (dataset === undefined || column === undefined || node.arguments[1] === undefined) {
          return fail(ctx, "unknown lookup dataset or column");
        }
        const key = evalNode(node.arguments[1], ctx);
        if (key === undefined) return undefined;
        if (key === null || Array.isArray(key)) return fail(ctx, "lookup needs a scalar key");
        const value = lookupValue(dataset, key, column, node.function === "lookupBand");
        return value === undefined || value === null
          ? fail(ctx, `no row in '${dataset.id}' for the lookup key`)
          : value;
      }
      if (isAggregate(node.function)) {
        const call = aggregateCall(node);
        if (!call) return fail(ctx, "invalid aggregate arguments");
        const key = aggregateKey(call);
        const value = ctx.bindings.slotEntries
          ? aggregateValue(call, ctx.bindings.slotEntries(call.slot))
          : ctx.bindings.aggregates?.[key];
        if (typeof value !== "number" || !Number.isFinite(value))
          return fail(ctx, "slot aggregate is unavailable");
        ctx.bindingTrace.push({ scope: "aggregates", definitionId: key, value });
        return value;
      }
      if (node.function === "if") {
        const condition = evalNode(node.arguments[0]!, ctx);
        if (condition === undefined) return undefined;
        if (typeof condition !== "boolean") return fail(ctx, "if expects a boolean condition");
        return evalNode(node.arguments[condition ? 1 : 2]!, ctx);
      }
      if (node.function === "has") {
        const choices = evalNode(node.arguments[0]!, ctx);
        if (choices === undefined) return undefined;
        const option = evalNode(node.arguments[1]!, ctx);
        if (option === undefined) return undefined;
        if (!Array.isArray(choices) || typeof option !== "string")
          return fail(ctx, "has expects a multi-choice field and option ID");
        return choices.includes(option);
      }
      if (node.function === "round") {
        const v = evalNode(node.arguments[0]!, ctx);
        if (v === undefined) return undefined;
        const n = num(v);
        if (n === undefined) return fail(ctx, "round expects a number");
        const mode = node.roundMode ?? "nearest";
        if (mode === "up") return Math.ceil(n);
        if (mode === "down") return Math.floor(n);
        return Math.round(n);
      }
      const numbers: number[] = [];
      for (const argument of node.arguments) {
        const value = evalNode(argument, ctx);
        if (value === undefined) return undefined;
        const number = num(value);
        if (number === undefined) return fail(ctx, `${node.function} expects numbers`);
        numbers.push(number);
      }
      switch (node.function) {
        case "min":
          return Math.min(...numbers);
        case "max":
          return Math.max(...numbers);
        case "floor":
          return Math.floor(numbers[0]!);
        case "ceil":
          return Math.ceil(numbers[0]!);
        case "abs":
          return Math.abs(numbers[0]!);
      }
    }
    case "pool":
      return evalPool(node, ctx);
  }
}

export function evaluate(
  compiled: CompiledExpressionV1,
  bindings: EvaluationBindings,
  rng?: Rng,
  limits: EvaluationLimits = PACKAGE_LIMITS,
  draw?: PoolDraw,
): EvalResult {
  const expression = renderExpression(compiled.ast);
  const nodeIds = new Map<ExpressionAstV1, string>();
  const identify = (node: ExpressionAstV1, path: string): void => {
    nodeIds.set(node, path);
    children(node).forEach((child, index) => {
      identify(child, `${path}.${index}`);
    });
  };
  const breakdown: RollBreakdown | undefined =
    compiled.context === "roll" ? { version: "1.0", rootId: "root", groups: [], terms: [] } : undefined;
  if (breakdown) identify(compiled.ast, breakdown.rootId);
  const ctx: Ctx = {
    nodeIds,
    evaluatedNodes: new Set(),
    breakdown,
    pools: new Map(bindings.rolled ?? []),
    bindings,
    bindingTrace: [],
    limits,
    draw: draw ?? rng ?? Math.random,
    dice: [],
    diagnostics: [],
    expression,
    value: (node) => evalNode(node, ctx),
  };
  const value = evalNode(compiled.ast, ctx);
  const invalidValue =
    value === null || Array.isArray(value) || (typeof value === "number" && !Number.isFinite(value));
  if (invalidValue) fail(ctx, "expression did not produce a finite scalar result");
  if (value === undefined || invalidValue) {
    if (ctx.diagnostics.some((diagnostic) => diagnostic.code === "budget_exceeded")) {
      return { ok: false, diagnostics: ctx.diagnostics };
    }
    const diagnostics =
      ctx.diagnostics.length > 0
        ? ctx.diagnostics
        : [{ code: "arithmetic_failure" as const, path: expression, message: "evaluation failed" }];
    if (breakdown) {
      if (breakdown.terms.at(-1)?.id === breakdown.rootId) breakdown.terms.pop();
      breakdown.terms.push({
        id: breakdown.rootId,
        operation: "fallback",
        operandIds: [],
        value: compiled.fallback,
      });
    }
    const roll = breakdown
      ? { total: num(compiled.fallback) ?? 0, dice: ctx.dice, expression, breakdown }
      : null;
    return {
      ok: true,
      result: compiled.fallback,
      roll,
      diagnostics,
      bindings: ctx.bindingTrace,
      rolled: ctx.pools,
    };
  }
  const roll = breakdown ? { total: num(value) ?? 0, dice: ctx.dice, expression, breakdown } : null;
  return {
    ok: true,
    result: value,
    roll,
    diagnostics: ctx.diagnostics,
    bindings: ctx.bindingTrace,
    rolled: ctx.pools,
  };
}
