import { describe, expect, it } from "vitest";
import { ExpressionAstV1Schema } from "../../package/schema/expression.ts";
import { parse } from "../parser.ts";
import { renderExpression } from "../render.ts";
import { tokenize } from "../tokenizer.ts";
import { inferType } from "../typecheck.ts";
import { EXPRESSION_FUNCTIONS, EXPRESSION_FUNCTION_NAMES, expressionFunction } from "./registry.ts";

type JsonSchema = { anyOf?: JsonSchema[]; properties?: Record<string, JsonSchema>; const?: unknown };

function schemaFunctionNames(): unknown[] {
  const variants = (JSON.parse(JSON.stringify(ExpressionAstV1Schema)) as JsonSchema).anyOf ?? [];
  const call = variants.find((variant) => variant.properties?.kind?.const === "call");
  return (call?.properties?.function?.anyOf ?? []).map((literal) => literal.const);
}

describe("expression function registry", () => {
  it("lists each function once, and the expression schema names them in that order", () => {
    expect(new Set(EXPRESSION_FUNCTION_NAMES).size).toBe(EXPRESSION_FUNCTIONS.length);
    expect(schemaFunctionNames()).toEqual(EXPRESSION_FUNCTION_NAMES);
  });

  it.each(EXPRESSION_FUNCTION_NAMES)("tokenizes, parses and renders %s", (name) => {
    const tokens = tokenize(`${name}(1)`);
    expect(tokens.ok && tokens.tokens[0]).toMatchObject({ kind: "function", name });
    const parsed = parse(`${name}(1, 2)`);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    expect(parsed.ast).toMatchObject({ kind: "call", function: name });
    expect(renderExpression(parsed.ast)).toBe(`${name}(1, 2)`);
    expect(expressionFunction(name)?.name).toBe(name);
  });

  it("accepts a rounding mode only on functions that declare one", () => {
    const withMode = EXPRESSION_FUNCTIONS.filter((fn) => fn.roundMode).map((fn) => fn.name);
    expect(withMode).toEqual(["round"]);
    const env = { fields: {}, inputs: {} };
    const call = (name: string) =>
      ({
        kind: "call",
        function: name,
        arguments: [{ kind: "numberLiteral", value: 1.5 }],
        roundMode: "down",
      }) as const;
    expect(inferType(call("round") as never, env)).toEqual({ ok: true, type: "number" });
    expect(inferType(call("abs") as never, env)).toMatchObject({
      ok: false,
      diagnostics: [{ message: "only round supports a rounding mode" }],
    });
  });
});
