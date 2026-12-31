import type { FieldOf } from "./types.ts";

// The rules take limits as they are written. What a character starts with has
// to stay within them, so it moves along when a limit does.

const inside = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Range = { min: number; max: number; default: number };

export function numberLimits(
  field: Range,
  { min = field.min, max = field.max }: { min?: number; max?: number },
): Range {
  return { min, max, default: inside(field.default, min, max) };
}

type ResourceLimits = Pick<FieldOf<"resource">, "min" | "max" | "default">;

/** `highest` is what a character starts with at most, and `max` how far that can be raised. */
export function resourceLimits(
  { min: before, max: most, default: start }: ResourceLimits,
  {
    min = before,
    highest,
    max = Math.max(most, highest ?? most),
  }: Partial<Record<"min" | "max" | "highest", number>>,
): ResourceLimits {
  const top = inside(highest ?? start.max, min, max);
  // What starts full stays full.
  const current = start.current === start.max ? top : inside(start.current, min, top);
  return { min, max, default: { current, max: top } };
}
