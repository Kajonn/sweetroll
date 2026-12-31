import { aggregateCall, aggregateKey, aggregateValue, type AggregateFunction } from "../data.ts";
import { fail } from "../evaluate-context.ts";
import { diag, type ExpressionFunction } from "./function.ts";

/**
 * Slot aggregates, such as `sum("inventory", "weight")`: they read the entries
 * a character holds in one slot.
 */
function aggregate<N extends AggregateFunction>(name: N): ExpressionFunction<N> {
  return {
    name,
    infer(call, env) {
      const parsed = aggregateCall(call);
      if (!parsed) return diag("invalid_expression", `${name} expects quoted slot and field IDs`);
      const slot = env.slots && Object.hasOwn(env.slots, parsed.slot) ? env.slots[parsed.slot] : undefined;
      if (!slot) return diag("missing_reference", `Unknown slot '${parsed.slot}' for this entity`);
      if (
        parsed.field &&
        (!Object.hasOwn(slot.fields, parsed.field) || slot.fields[parsed.field] !== "number")
      ) {
        return diag(
          "invalid_expression",
          `Aggregate field '${parsed.field}' must be numeric across templates accepted by '${parsed.slot}'`,
        );
      }
      if (
        parsed.flag &&
        (!Object.hasOwn(slot.fields, parsed.flag) || slot.fields[parsed.flag] !== "boolean")
      ) {
        return diag(
          "invalid_expression",
          `Aggregate filter '${parsed.flag}' must be boolean across templates accepted by '${parsed.slot}'`,
        );
      }
      return { ok: true, type: "number" };
    },
    evaluate(call, ctx) {
      const parsed = aggregateCall(call);
      if (!parsed) return fail(ctx, "invalid aggregate arguments");
      const key = aggregateKey(parsed);
      const value = ctx.bindings.slotEntries
        ? aggregateValue(parsed, ctx.bindings.slotEntries(parsed.slot))
        : ctx.bindings.aggregates?.[key];
      if (typeof value !== "number" || !Number.isFinite(value))
        return fail(ctx, "slot aggregate is unavailable");
      ctx.bindingTrace.push({ scope: "aggregates", definitionId: key, value });
      return value;
    },
  };
}

export const sum = aggregate("sum");
export const count = aggregate("count");
export const sumWhere = aggregate("sumWhere");
export const countWhere = aggregate("countWhere");
export const maxOf = aggregate("maxOf");
