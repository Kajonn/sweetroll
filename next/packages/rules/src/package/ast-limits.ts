import { children } from "../language/groups.ts";
import { PACKAGE_LIMITS } from "./limits.ts";
import type { PackageDiagnostic } from "./diagnostics.ts";
import type { ExpressionAstV1 } from "./schema/index.ts";

// Expression AST limits. The preflight runs on untrusted input before schema
// validation, so it checks node shapes itself and gives up quietly on anything
// it cannot read.

export function preflightPackageAstLimits(value: unknown, prefix = ""): PackageDiagnostic[] {
  try {
    if (!isObject(value) || !Array.isArray(value.expressions)) return [];
    const diagnostics: PackageDiagnostic[] = [];
    for (const [expressionIndex, expression] of value.expressions.entries()) {
      if (!isObject(expression)) continue;
      if (!isObject(expression.ast)) return [];
      const exceeded = preflightAst(expression.ast);
      if (exceeded === "invalid") return [];
      if (exceeded === null) continue;
      diagnostics.push({
        code: "limit_exceeded",
        path: `${prefix}/expressions/${expressionIndex}/ast`,
        message:
          exceeded === "nodes"
            ? `Expression AST exceeds ${PACKAGE_LIMITS.expressionAstNodes} nodes.`
            : `Expression AST exceeds depth ${PACKAGE_LIMITS.expressionAstDepth}.`,
      });
    }
    return diagnostics;
  } catch {
    return [];
  }
}

export function preflightExportAstLimits(value: unknown): PackageDiagnostic[] {
  try {
    if (!isObject(value)) return [];
    return preflightPackageAstLimits(value.package, "/package");
  } catch {
    return [];
  }
}

export function measureAst(root: ExpressionAstV1): { depth: number; nodes: number } {
  const pending: { node: ExpressionAstV1; depth: number }[] = [{ node: root, depth: 1 }];
  let depth = 0;
  let nodes = 0;
  while (pending.length > 0) {
    const current = pending.pop()!;
    nodes += 1;
    depth = Math.max(depth, current.depth);
    const childDepth = current.depth + 1;
    for (const node of children(current.node)) pending.push({ node, depth: childDepth });
  }
  return { depth, nodes };
}

function preflightAst(root: Record<string, unknown>): "depth" | "invalid" | "nodes" | null {
  const pending: { node: unknown; depth: number }[] = [{ node: root, depth: 1 }];
  let nodes = 0;
  let nextIndex = 0;
  while (nextIndex < pending.length) {
    const current = pending[nextIndex++]!;
    if (current.depth > PACKAGE_LIMITS.expressionAstDepth) return "depth";
    nodes += 1;
    if (nodes > PACKAGE_LIMITS.expressionAstNodes) return "nodes";
    if (!isObject(current.node) || !isLocallyValidAstNode(current.node)) return "invalid";

    const childDepth = current.depth + 1;
    for (const node of children(current.node as ExpressionAstV1)) pending.push({ node, depth: childDepth });
  }
  return null;
}

function isLocallyValidAstNode(node: Record<string, unknown>): boolean {
  switch (node.kind) {
    case "numberLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && isFiniteNumber(node.value);
    case "stringLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && typeof node.value === "string";
    case "booleanLiteral":
      return hasOnlyKeys(node, ["kind", "value"]) && typeof node.value === "boolean";
    case "reference":
      return (
        hasOnlyKeys(node, ["kind", "scope", "id"], ["part"]) &&
        (node.scope === "fields" ||
          node.scope === "inputs" ||
          node.scope === "item" ||
          node.scope === "roll" ||
          node.scope === "target" ||
          node.scope === "opposed") &&
        (node.part === undefined ||
          ((node.scope === "fields" || node.scope === "item" || node.scope === "target") &&
            (node.part === "current" || node.part === "max"))) &&
        typeof node.id === "string" &&
        /^[a-z][a-z0-9_]{0,63}$/.test(node.id)
      );
    case "unary":
      return (
        hasOnlyKeys(node, ["kind", "operator", "operand"]) &&
        (node.operator === "-" || node.operator === "!") &&
        isObject(node.operand)
      );
    case "binary":
      return (
        hasOnlyKeys(node, ["kind", "operator", "left", "right"]) &&
        typeof node.operator === "string" &&
        ["+", "-", "*", "/", "%", "==", "!=", "<", "<=", ">", ">=", "&&", "||"].includes(node.operator) &&
        isObject(node.left) &&
        isObject(node.right)
      );
    case "call":
      return (
        hasOnlyKeys(node, ["kind", "function", "arguments"], ["roundMode"]) &&
        typeof node.function === "string" &&
        [
          "min",
          "max",
          "round",
          "floor",
          "ceil",
          "abs",
          "if",
          "has",
          "lookup",
          "lookupBand",
          "sum",
          "count",
          "sumWhere",
          "countWhere",
          "maxOf",
        ].includes(node.function) &&
        Array.isArray(node.arguments) &&
        node.arguments.length <= 8 &&
        node.arguments.every(isObject) &&
        (!Object.hasOwn(node, "roundMode") ||
          node.roundMode === "nearest" ||
          node.roundMode === "down" ||
          node.roundMode === "up")
      );
    case "pool": {
      if (
        !hasOnlyKeys(node, ["kind", "source", "modifiers"], ["group", "reducer"]) ||
        !isObject(node.source) ||
        !Array.isArray(node.modifiers) ||
        node.modifiers.length > 2
      )
        return false;
      const source = node.source;
      if (source.kind === "dice") {
        if (
          !hasOnlyKeys(source, ["kind", "count", "sides"]) ||
          !isObject(source.count) ||
          !isObject(source.sides)
        )
          return false;
      } else if (source.kind === "custom") {
        if (
          !hasOnlyKeys(source, ["kind", "count", "dieId"]) ||
          !isObject(source.count) ||
          typeof source.dieId !== "string"
        )
          return false;
      } else if (
        source.kind !== "rolled" ||
        !hasOnlyKeys(source, ["kind", "groupId"]) ||
        typeof source.groupId !== "string"
      )
        return false;
      if (
        !node.modifiers.every(
          (modifier) =>
            isObject(modifier) &&
            ((modifier.kind === "explode" &&
              hasOnlyKeys(modifier, ["kind"], ["face"]) &&
              (modifier.face === undefined || isObject(modifier.face))) ||
              (modifier.kind === "rerollOnce" &&
                hasOnlyKeys(modifier, ["kind", "face"]) &&
                isObject(modifier.face))),
        )
      )
        return false;
      if (node.reducer === undefined) return true;
      if (!isObject(node.reducer)) return false;
      if (node.reducer.kind === "countSymbol") {
        return hasOnlyKeys(node.reducer, ["kind", "symbol"]) && typeof node.reducer.symbol === "string";
      }
      return (
        hasOnlyKeys(node.reducer, ["kind", "amount"]) &&
        typeof node.reducer.kind === "string" &&
        ["keepHighest", "keepLowest", "countAtLeast", "countAtMost", "countEqual"].includes(
          node.reducer.kind,
        ) &&
        isObject(node.reducer.amount)
      );
    }
    default:
      return false;
  }
}

function hasOnlyKeys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  const keys = Object.keys(value);
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
