import type { CustomDie } from "../package/schema/dice.ts";
import { children } from "./ast.ts";
import { containsDice, drawsDice } from "./groups.ts";
import type { DefinitionId, ExpressionAstV1, FieldV1, ValueType } from "../package/schema/index.ts";
import { fieldType } from "../fields/registry.ts";
import type { RulesDataset, SlotEnvironment } from "./data.ts";
import type { RulesDiagnostic } from "./diagnostic.ts";
import { expressionFunction } from "./functions/registry.ts";

export type FieldBindingType = ValueType | "choiceSet";

export type ExpressionCompileEnv = {
  fields: Record<string, FieldBindingType>;
  inputs: Record<string, ValueType>;
  item?: Record<string, FieldBindingType>;
  target?: Record<string, FieldBindingType>;
  opposed?: Record<string, ValueType>;
  /** Outcome expressions only: values of the roll being described (`roll.total`). */
  roll?: Record<string, ValueType>;
  dice?: readonly CustomDie[] | undefined;
  datasets?: readonly RulesDataset[];
  slots?: SlotEnvironment;
};

export type InferResult =
  | { ok: true; type: FieldBindingType }
  | { ok: false; diagnostics: RulesDiagnostic[] };

function diag(code: string, message: string): InferResult {
  return { ok: false, diagnostics: [{ code, path: "", message }] };
}

export function referenceKey(reference: Extract<ExpressionAstV1, { kind: "reference" }>): string {
  return reference.part === undefined ? reference.id : `${reference.id}.${reference.part}`;
}

export function inferType(ast: ExpressionAstV1, env: ExpressionCompileEnv): InferResult {
  switch (ast.kind) {
    case "numberLiteral":
      return { ok: true, type: "number" };
    case "stringLiteral":
      return { ok: true, type: "text" };
    case "booleanLiteral":
      return { ok: true, type: "boolean" };
    case "reference": {
      const map = env[ast.scope] ?? {};
      const key = referenceKey(ast);
      if (!Object.hasOwn(map, key))
        return diag("missing_reference", `unknown ${ast.scope} reference '${key}'`);
      return { ok: true, type: map[key]! };
    }
    case "unary": {
      const op = inferType(ast.operand, env);
      if (!op.ok) return op;
      if (ast.operator === "!") {
        return op.type === "boolean"
          ? { ok: true, type: "boolean" }
          : diag("invalid_expression", "operand of '!' must be boolean");
      }
      return op.type === "number"
        ? { ok: true, type: "number" }
        : diag("invalid_expression", "operand of unary '-' must be number");
    }
    case "binary": {
      const l = inferType(ast.left, env);
      if (!l.ok) return l;
      const r = inferType(ast.right, env);
      if (!r.ok) return r;
      switch (ast.operator) {
        case "+":
        case "-":
        case "*":
        case "/":
        case "%":
          return l.type === "number" && r.type === "number"
            ? { ok: true, type: "number" }
            : diag("invalid_expression", "arithmetic operands must be number");
        case "<":
        case "<=":
        case ">":
        case ">=":
          return l.type === "number" && r.type === "number"
            ? { ok: true, type: "boolean" }
            : diag("invalid_expression", "comparison operands must be number");
        case "==":
        case "!=":
          return l.type === r.type && l.type !== "choiceSet"
            ? { ok: true, type: "boolean" }
            : diag("invalid_expression", "equality operands must have the same type");
        case "&&":
        case "||":
          return l.type === "boolean" && r.type === "boolean"
            ? { ok: true, type: "boolean" }
            : diag("invalid_expression", "'&&'/'||' operands must be boolean");
      }
      return diag("invalid_expression", "unknown operator");
    }
    case "call": {
      const fn = expressionFunction(ast.function);
      if (fn === undefined) return diag("invalid_expression", `unknown function '${ast.function}'`);
      if (ast.roundMode !== undefined && !fn.roundMode) {
        return diag("invalid_expression", "only round supports a rounding mode");
      }
      return fn.infer(ast, env, (argument) => inferType(argument, env));
    }
    case "pool": {
      if (ast.source.kind === "custom") {
        const { dieId } = ast.source;
        if (!env.dice?.some((die) => die.id === dieId)) {
          return diag("missing_reference", `Unknown custom die '${dieId}'.`);
        }
      }
      if (ast.reducer && "symbol" in ast.reducer && !/^[a-z][a-z0-9_]{0,63}$/.test(ast.reducer.symbol)) {
        return diag("invalid_expression", "Invalid dice symbol ID.");
      }
      for (const parameter of children(ast)) {
        const result = inferType(parameter, env);
        if (!result.ok) return result;
        if (result.type !== "number")
          return diag("invalid_expression", "dice pool parameters must be numbers");
      }
      return { ok: true, type: "number" };
    }
  }
}

export function resolveDependencies(ast: ExpressionAstV1): DefinitionId[] {
  const out: DefinitionId[] = [];
  const seen = new Set<string>();
  const walk = (node: ExpressionAstV1): void => {
    if (node.kind === "reference") {
      const key = `${node.scope}:${node.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(node.id);
      }
    }
    children(node).forEach(walk);
  };
  walk(ast);
  return out;
}

export function checkDeterministic(
  ast: ExpressionAstV1,
  context: "computed" | "roll" | "validation" | "outcome",
): RulesDiagnostic[] {
  if (context === "roll" || !containsDice(ast)) return [];
  // An outcome describes a finished roll: it may read rolled("group") but never draws dice.
  if (context === "outcome") {
    return drawsDice(ast)
      ? [
          {
            code: "invalid_expression",
            path: "",
            message: 'an outcome cannot roll new dice; read the roll with roll.total or rolled("group")',
          },
        ]
      : [];
  }
  return [
    { code: "invalid_expression", path: "", message: "dice expressions are only valid in roll contexts" },
  ];
}

export function entityFieldTypes(fields: readonly FieldV1[]): Record<string, FieldBindingType> {
  const types: Record<string, FieldBindingType> = {};
  for (const field of fields) Object.assign(types, fieldType(field).bindingTypes(field));
  return types;
}
