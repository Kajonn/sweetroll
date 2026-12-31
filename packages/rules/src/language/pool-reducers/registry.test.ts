import { describe, expect, it } from "vitest";

import { ExpressionAstV1Schema } from "../../package/schema/expression.ts";
import { createDeterministicRng } from "../../engine/deterministic-rng.ts";
import { compileExpression } from "../compile.ts";
import { evaluate } from "../evaluate.ts";
import { parse } from "../parser.ts";
import { validatePushPolicies } from "../push-policy.ts";
import { renderExpression } from "../render.ts";
import { RollBreakdownSchema, type DieResult } from "../result.ts";
import { tokenize } from "../tokenizer.ts";
import { countSymbol } from "./symbol.ts";
import {
  AMOUNT_REDUCER_KINDS,
  POOL_REDUCERS,
  POOL_REDUCER_FUNCTION_NAMES,
  SYMBOL_REDUCER_KINDS,
  poolReducer,
} from "./registry.ts";

type JsonSchema = { anyOf?: JsonSchema[]; properties?: Record<string, JsonSchema>; const?: unknown };
const json = (schema: unknown) => JSON.parse(JSON.stringify(schema)) as JsonSchema;
const consts = (schema: JsonSchema | undefined) => (schema?.anyOf ?? [schema]).map((item) => item?.const);

function schemaReducerKinds(): unknown[] {
  const pool = json(ExpressionAstV1Schema).anyOf?.find(
    (variant) => variant.properties?.kind?.const === "pool",
  );
  return (pool?.properties?.reducer?.anyOf ?? []).flatMap((variant) => consts(variant.properties?.kind));
}

function breakdownOperations(): unknown[] {
  const groups = json(RollBreakdownSchema).properties?.groups as { items?: JsonSchema } | undefined;
  return consts(groups?.items?.properties?.operation);
}

const chain = (...values: number[]) => values.map((value): DieResult => ({ sides: 6, value, kept: true }));

describe("pool reducer registry", () => {
  it("gives the expression schema and the dice breakdown their reducer kinds", () => {
    const kinds = POOL_REDUCERS.map((reducer) => reducer.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(schemaReducerKinds()).toEqual([...AMOUNT_REDUCER_KINDS, ...SYMBOL_REDUCER_KINDS]);
    expect(breakdownOperations()).toEqual(["sum", ...kinds.toSorted()]);
  });

  it.each(POOL_REDUCER_FUNCTION_NAMES)("tokenizes, parses and renders %s", (name) => {
    const reducer = POOL_REDUCERS.find((candidate) => candidate.functionNames.some((n) => n === name))!;
    const argument = reducer.argument === "symbol" ? '"hit"' : "2";
    const source = `${name}(dice(4, 6), ${argument})`;
    const tokens = tokenize(source);
    expect(tokens.ok && tokens.tokens[0]).toMatchObject({ kind: "function", name });
    const parsed = parse(source);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.diagnostics));
    expect(parsed.ast).toMatchObject({ kind: "pool", reducer: { kind: reducer.kind } });
    // A keep pool of literal dice renders as its shorthand, such as `4d6kh2`.
    const shorthand = reducer.argument === "amount" ? reducer.shorthand : undefined;
    expect(renderExpression(parsed.ast)).toBe(
      shorthand === undefined ? `${reducer.functionNames[0]}(dice(4, 6), ${argument})` : `4d6${shorthand}2`,
    );
  });

  it("reads and writes each shorthand suffix", () => {
    for (const reducer of POOL_REDUCERS) {
      if (reducer.argument !== "amount" || reducer.shorthand === undefined) continue;
      const parsed = parse(`4d6${reducer.shorthand}3`);
      expect(parsed.ok && parsed.ast).toMatchObject({ reducer: { kind: reducer.kind } });
      if (parsed.ok) expect(renderExpression(parsed.ast)).toBe(`4d6${reducer.shorthand}3`);
    }
  });

  it("keeps, counts and marks the dice", () => {
    const keep = poolReducer("keepHighest");
    const chains = [chain(2), chain(6), chain(4)].map((dice) => ({ chain: dice, total: dice[0]!.value }));
    expect(keep.argument === "amount" && keep.reduce(chains, 2, true)).toBe(10);
    expect(chains.flatMap(({ chain: dice }) => dice.map((die) => die.kept))).toEqual([true, true, false]);

    const atLeast = poolReducer("countAtLeast");
    const counted = [chain(5), chain(3)].map((dice) => ({ chain: dice, total: dice[0]!.value }));
    expect(atLeast.argument === "amount" && atLeast.reduce(counted, 4, true)).toBe(1);
    expect(counted.map(({ chain: dice }) => dice[0]!.success)).toEqual([true, false]);

    const faces = [
      { ...chain(1)[0]!, symbols: { hit: 2 } },
      { ...chain(2)[0]!, symbols: { miss: 1 } },
    ];
    expect(countSymbol.reduce(faces, "hit")).toBe(2);
  });

  it("records the amount where the breakdown expects it", () => {
    const compiled = compileExpression("keepLowest(dice(3, 6), 1) + countEqual(dice(2, 6), 6)", {
      env: { fields: {}, inputs: {} } as never,
      resultType: "number",
      context: "roll",
      fallback: 0,
    });
    if (!compiled.ok) throw new Error("does not compile");
    const result = evaluate(
      { id: "expr", ...compiled.value },
      { fields: {}, inputs: {} },
      createDeterministicRng("0123456789abcdef0123456789abcdef", "00000000-0000-4000-8000-000000000001"),
    );
    expect(result.ok && result.roll?.breakdown.groups).toMatchObject([
      { operation: "keepLowest", keepCount: 1 },
      { operation: "countEqual", threshold: 6 },
    ]);
  });

  it.each(POOL_REDUCERS.filter((reducer) => reducer.argument === "amount"))(
    "lets a push vary $kind unless it keeps some dice",
    (reducer) => {
      const parsed = parse(`${reducer.functionNames[0]}(group("pool", "Pool", dice(4, 6)), 2)`);
      if (!parsed.ok) throw new Error("does not parse");
      const diagnostics = validatePushPolicies({
        actions: [
          {
            kind: "roll",
            id: "test",
            label: "Test",
            expressionId: "expr",
            inputs: [],
            outputTemplate: "{total}",
            pushPolicy: {
              version: "1.0",
              maxAttempts: 1,
              successThreshold: 1,
              allowOnSuccess: true,
              groups: [{ groupId: "pool", lockedFaces: [], reportedFaces: [] }],
            },
          },
        ],
        templates: [],
        expressions: [{ id: "expr", ast: parsed.ast }],
      });
      // Keeping dice is not additive: a reroll can change which dice count.
      const keeps = reducer.kind === "keepHighest" || reducer.kind === "keepLowest";
      expect(diagnostics.length > 0).toBe(keeps);
    },
  );
});
