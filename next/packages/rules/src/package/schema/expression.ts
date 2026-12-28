import { Type, type Static, type TLiteral, type TObject } from "@sinclair/typebox";

import { EXPRESSION_FUNCTION_NAMES } from "../../language/functions/registry.ts";
import { AMOUNT_REDUCER_KINDS, SYMBOL_REDUCER_KINDS } from "../../language/pool-reducers/registry.ts";

import { PACKAGE_LIMITS } from "../limits.ts";
import { DefinitionIdSchema, ScalarValueSchema, ValueTypeSchema } from "./common.ts";

type Literals<T extends readonly string[]> = { -readonly [K in keyof T]: TLiteral<T[K] & string> };
type FunctionLiterals = Literals<typeof EXPRESSION_FUNCTION_NAMES>;
type AmountLiterals = Literals<typeof AMOUNT_REDUCER_KINDS>;
type SymbolObjects<T extends readonly string[]> = {
  -readonly [K in keyof T]: TObject<{ kind: TLiteral<T[K] & string>; symbol: typeof DefinitionIdSchema }>;
};

export const ExpressionAstV1Schema = Type.Recursive(
  (ExpressionAstV1) =>
    Type.Union([
      Type.Object(
        {
          kind: Type.Literal("numberLiteral"),
          value: Type.Number(),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("stringLiteral"),
          value: Type.String(),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("booleanLiteral"),
          value: Type.Boolean(),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("reference"),
          scope: Type.Union([
            Type.Literal("fields"),
            Type.Literal("inputs"),
            Type.Literal("item"),
            Type.Literal("roll"),
            Type.Literal("target"),
            Type.Literal("opposed"),
          ]),
          id: DefinitionIdSchema,
          part: Type.Optional(Type.Union([Type.Literal("current"), Type.Literal("max")])),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("unary"),
          operator: Type.Union([Type.Literal("-"), Type.Literal("!")]),
          operand: ExpressionAstV1,
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("binary"),
          operator: Type.Union([
            Type.Literal("+"),
            Type.Literal("-"),
            Type.Literal("*"),
            Type.Literal("/"),
            Type.Literal("%"),
            Type.Literal("=="),
            Type.Literal("!="),
            Type.Literal("<"),
            Type.Literal("<="),
            Type.Literal(">"),
            Type.Literal(">="),
            Type.Literal("&&"),
            Type.Literal("||"),
          ]),
          left: ExpressionAstV1,
          right: ExpressionAstV1,
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("call"),
          function: Type.Union(
            EXPRESSION_FUNCTION_NAMES.map((name) => Type.Literal(name)) as FunctionLiterals,
          ),
          arguments: Type.Array(ExpressionAstV1, { maxItems: 8 }),
          roundMode: Type.Optional(
            Type.Union([Type.Literal("nearest"), Type.Literal("down"), Type.Literal("up")]),
          ),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          kind: Type.Literal("pool"),
          source: Type.Union([
            Type.Object(
              { kind: Type.Literal("dice"), count: ExpressionAstV1, sides: ExpressionAstV1 },
              { additionalProperties: false },
            ),
            Type.Object(
              { kind: Type.Literal("custom"), count: ExpressionAstV1, dieId: DefinitionIdSchema },
              { additionalProperties: false },
            ),
            Type.Object(
              { kind: Type.Literal("rolled"), groupId: DefinitionIdSchema },
              { additionalProperties: false },
            ),
          ]),
          group: Type.Optional(
            Type.Object(
              {
                id: DefinitionIdSchema,
                label: Type.String({ minLength: 1, maxLength: 120 }),
              },
              { additionalProperties: false },
            ),
          ),
          modifiers: Type.Array(
            Type.Union([
              Type.Object(
                { kind: Type.Literal("explode"), face: Type.Optional(ExpressionAstV1) },
                { additionalProperties: false },
              ),
              Type.Object(
                { kind: Type.Literal("rerollOnce"), face: ExpressionAstV1 },
                { additionalProperties: false },
              ),
            ]),
            { maxItems: 2 },
          ),
          // The reducers of `language/pool-reducers/registry.ts`, in its order.
          reducer: Type.Optional(
            Type.Union([
              Type.Object(
                {
                  kind: Type.Union(AMOUNT_REDUCER_KINDS.map((kind) => Type.Literal(kind)) as AmountLiterals),
                  amount: ExpressionAstV1,
                },
                { additionalProperties: false },
              ),
              ...(SYMBOL_REDUCER_KINDS.map((kind) =>
                Type.Object(
                  { kind: Type.Literal(kind), symbol: DefinitionIdSchema },
                  { additionalProperties: false },
                ),
              ) as SymbolObjects<typeof SYMBOL_REDUCER_KINDS>),
            ]),
          ),
        },
        { additionalProperties: false },
      ),
    ]),
  { $id: "ExpressionAstV1" },
);
export type ExpressionAstV1 = Static<typeof ExpressionAstV1Schema>;
export type PoolAst = Extract<ExpressionAstV1, { kind: "pool" }>;

export const CompiledExpressionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    languageVersion: Type.Literal("1.0"),
    context: Type.Union([
      Type.Literal("computed"),
      Type.Literal("roll"),
      Type.Literal("validation"),
      Type.Literal("outcome"),
    ]),
    resultType: ValueTypeSchema,
    inferredType: ValueTypeSchema,
    fallback: ScalarValueSchema,
    dependencies: Type.Array(DefinitionIdSchema, { maxItems: PACKAGE_LIMITS.expressions }),
    cost: Type.Integer({ minimum: 1, maximum: PACKAGE_LIMITS.expressionAstNodes }),
    ast: ExpressionAstV1Schema,
  },
  { additionalProperties: false },
);
export type CompiledExpressionV1 = Static<typeof CompiledExpressionV1Schema>;
