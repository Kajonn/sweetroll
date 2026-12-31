import { literalId, lookupValue } from "../data.ts";
import { fail } from "../evaluate-context.ts";
import { diag, type ExpressionFunction } from "./function.ts";

/**
 * `lookup("dataset", key, "column")` reads the row whose key equals `key`;
 * `lookupBand` reads the row with the highest numeric key at or below it.
 */
function datasetLookup<N extends "lookup" | "lookupBand">(name: N): ExpressionFunction<N> {
  const band = name === "lookupBand";
  return {
    name,
    infer(call, env, infer) {
      const [datasetArgument, key, columnArgument] = call.arguments;
      const datasetId = literalId(datasetArgument);
      const column = literalId(columnArgument);
      if (call.arguments.length !== 3 || !datasetId || !column || !key) {
        return diag(
          "invalid_expression",
          `${name} expects a quoted dataset ID, a key and a quoted column ID`,
        );
      }
      const dataset = env.datasets?.find((candidate) => candidate.id === datasetId);
      if (!dataset?.keyColumn || !dataset.columns || !Object.hasOwn(dataset.columns, column)) {
        return diag("missing_reference", `Unknown typed dataset or column '${datasetId}.${column}'`);
      }
      const keyType = dataset.columns[dataset.keyColumn];
      const inferredKey = infer(key);
      if (!inferredKey.ok) return inferredKey;
      if (inferredKey.type !== keyType || (band && keyType !== "number")) {
        return diag(
          "invalid_expression",
          `${name} key must match the dataset key type; lookupBand requires numbers`,
        );
      }
      return { ok: true, type: dataset.columns[column]! };
    },
    evaluate(call, ctx) {
      const dataset = ctx.bindings.datasets?.find((table) => table.id === literalId(call.arguments[0]));
      const column = literalId(call.arguments[2]);
      if (dataset === undefined || column === undefined || call.arguments[1] === undefined) {
        return fail(ctx, "unknown lookup dataset or column");
      }
      const key = ctx.value(call.arguments[1]);
      if (key === undefined) return undefined;
      if (key === null || Array.isArray(key)) return fail(ctx, "lookup needs a scalar key");
      const value = lookupValue(dataset, key, column, band);
      return value === undefined || value === null
        ? fail(ctx, `The table "${dataset.label ?? dataset.id}" has no row for this value.`)
        : value;
    },
  };
}

export const lookup = datasetLookup("lookup");
export const lookupBand = datasetLookup("lookupBand");
