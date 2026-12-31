// How a resource changes. The engine and the estimates of a client share this,
// so both reach the same number. It imports nothing: clients load it.

export type ResourceAmounts = { readonly current: number; readonly max: number };
type Limits = { readonly min: number; readonly step: number };

export function onStep(value: number, min: number, step: number): boolean {
  if (!Number.isFinite(step) || step <= 0) return false;
  const quotient = (value - min) / step;
  return Math.abs(quotient - Math.round(quotient)) < 1e-9;
}

export const bumped = (value: ResourceAmounts, { step }: Limits, direction: 1 | -1): ResourceAmounts => ({
  current: value.current + direction * step,
  max: value.max,
});

/** An amount such as damage or healing stops at the minimum and the character's maximum. */
export const adjusted = (value: ResourceAmounts, { min }: Limits, delta: number): ResourceAmounts => ({
  current: Math.max(min, Math.min(value.max, value.current + delta)),
  max: value.max,
});

/** Lowering the maximum alone lowers a higher current value with it. */
export function assigned(
  value: ResourceAmounts,
  to: { readonly current?: number | undefined; readonly max?: number | undefined },
): ResourceAmounts {
  const max = to.max ?? value.max;
  return { current: to.current ?? Math.min(value.current, max), max };
}

/** Whether a resource may hold these amounts, apart from the highest maximum of its definition. */
export const holds = ({ current, max }: ResourceAmounts, { min, step }: Limits): boolean =>
  max >= min && current >= min && current <= max && onStep(current, min, step) && onStep(max, min, step);
