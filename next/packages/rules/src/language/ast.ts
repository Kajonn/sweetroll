import type { ExpressionAstV1 } from "../package/schema/index.ts";

/** The direct child nodes of an expression node, in evaluation order. */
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
