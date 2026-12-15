import type { ExpressionAstV1 } from "../package/schema/index.ts";
import type { RulesDiagnostic } from "./diagnostic.ts";

export function children(node: ExpressionAstV1): ExpressionAstV1[] {
  switch (node.kind) {
    case "binary":
      return [node.left, node.right];
    case "unary":
      return [node.operand];
    case "call":
      return node.arguments;
    case "pool": {
      const source = node.source.kind === "rolled" ? [] : [node.source.count];
      if (node.source.kind === "dice") source.push(node.source.sides);
      const faces = node.modifiers.flatMap((modifier) => (modifier.face ? [modifier.face] : []));
      return [
        ...source,
        ...faces,
        ...(node.reducer && node.reducer.kind !== "countSymbol" ? [node.reducer.amount] : []),
      ];
    }
    default:
      return [];
  }
}

export function containsDice(ast: ExpressionAstV1): boolean {
  return ast.kind === "pool" || children(ast).some(containsDice);
}

export function drawsDice(ast: ExpressionAstV1): boolean {
  return (ast.kind === "pool" && ast.source.kind !== "rolled") || children(ast).some(drawsDice);
}

export function hasDiceGroups(ast: ExpressionAstV1): boolean {
  return (ast.kind === "pool" && ast.group !== undefined) || children(ast).some(hasDiceGroups);
}

/** Named groups of an expression, in the order they are rolled; a group named in two branches is listed once. */
export function namedGroups(ast: ExpressionAstV1): string[] {
  const walk = (node: ExpressionAstV1): string[] => {
    const own =
      node.kind === "pool" && node.group !== undefined && node.source.kind !== "rolled"
        ? [node.group.id]
        : [];
    return [...children(node).flatMap(walk), ...own];
  };
  return [...new Set(walk(ast))];
}

function replace(target: Set<string>, source: ReadonlySet<string>): void {
  target.clear();
  for (const id of source) target.add(id);
}

/**
 * `rolled` lists groups that were rolled before this expression runs: an
 * outcome expression reads the groups of the roll it describes.
 */
export function validateDiceGroups(
  ast: ExpressionAstV1,
  rolled: readonly string[] = [],
  customDice?: ReadonlySet<string>,
): RulesDiagnostic[] {
  const diagnostics: RulesDiagnostic[] = [];
  const ids = new Set<string>(rolled);
  const available = new Set<string>(rolled);
  const fail = (message: string) => diagnostics.push({ code: "invalid_expression", path: "", message });

  const branch = (node: ExpressionAstV1) => {
    const prior = new Set(available);
    walk(node);
    for (const id of available) if (!prior.has(id)) available.delete(id);
  };
  function walk(node: ExpressionAstV1): void {
    if (node.kind === "call" && node.function === "if") {
      const [condition, ...branches] = node.arguments;
      if (condition) walk(condition);
      // Only one branch runs, so each branch may name the same group (design
      // 6.4, SRD gaps S8). A group rolled on every branch is available after.
      const beforeIds = new Set(ids);
      const beforeAvailable = new Set(available);
      const outcomes = branches.map((node) => {
        replace(ids, beforeIds);
        replace(available, beforeAvailable);
        walk(node);
        return { ids: new Set(ids), available: new Set(available) };
      });
      replace(ids, new Set(outcomes.flatMap((outcome) => [...outcome.ids])));
      replace(
        available,
        new Set([
          ...beforeAvailable,
          ...[...(outcomes[0]?.available ?? [])].filter((id) =>
            outcomes.every((outcome) => outcome.available.has(id)),
          ),
        ]),
      );
      if (ids.size > 32) fail("At most 32 named dice groups are supported.");
      return;
    }
    if (node.kind === "binary" && (node.operator === "&&" || node.operator === "||")) {
      walk(node.left);
      branch(node.right);
      return;
    }
    if (node.kind === "pool" && node.source.kind === "rolled") {
      if (!available.has(node.source.groupId))
        fail(`Group '${node.source.groupId}' must be rolled before it is reused.`);
      if (node.group || node.modifiers.length) fail("Reused dice cannot be named or modified again.");
      children(node).forEach(walk);
      return;
    }
    children(node).forEach(walk);
    if (node.kind !== "pool") return;
    if (node.source.kind === "custom" && customDice && !customDice.has(node.source.dieId))
      fail(`Unknown custom die '${node.source.dieId}'.`);
    if (node.modifiers[0]?.kind === "explode" && node.modifiers.length > 1)
      fail("Reroll once before applying explosions.");
    if (new Set(node.modifiers.map((modifier) => modifier.kind)).size !== node.modifiers.length)
      fail("Each dice pool modifier can be used only once.");
    if (!node.group) return;
    if (children(node).some(drawsDice)) fail("Named dice pool parameters cannot draw new dice.");
    const { id, label } = node.group;
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(id) || label.length < 1 || label.length > 120)
      fail("Invalid dice group ID or label.");
    if (ids.has(id)) fail("Dice group IDs must be unique per expression.");
    ids.add(id);
    available.add(id);
    if (ids.size > 32) fail("At most 32 named dice groups are supported.");
  }
  walk(ast);
  return diagnostics;
}
