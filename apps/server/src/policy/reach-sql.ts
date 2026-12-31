import type { Reach } from "./campaigns.ts";

/** A condition with its parameters. */
export type Condition = { readonly sql: string; readonly params: readonly unknown[] };

/**
 * The condition that lets through what a person sees. `audience` and `own`
 * are SQL for the audience and the person it belongs to; `named` is a query
 * of the people named. The parameters are numbered from `first`.
 */
export function inReach(
  reach: Reach,
  userId: string,
  source: { readonly audience: string; readonly own: string; readonly named?: string },
  first = 1,
): Condition {
  const [all, own, person, named] = [first, first + 1, first + 2, first + 3].map((n) => `$${n}`);
  const ways = [
    `${source.audience} = ANY(${all})`,
    `(${source.audience} = ANY(${own}) AND ${source.own} = ${person})`,
    ...(source.named === undefined
      ? []
      : [`(${source.audience} = ANY(${named}) AND ${person} IN (${source.named}))`]),
  ];
  return {
    sql: `(${ways.join(" OR ")})`,
    params: [reach.all, reach.own, userId, ...(source.named === undefined ? [] : [reach.named])],
  };
}
