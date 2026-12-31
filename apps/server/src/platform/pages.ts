// Lists are read in pages: one row more than fits says whether another follows,
// and the sort values of the last row shown say where it starts.

export type After = { readonly limit: number; readonly after?: readonly string[] | undefined };

/** The rows of one page, and the sort values of its last one when another page follows. */
export function pageOf<Row, Item>(
  rows: readonly Row[],
  limit: number,
  toItem: (row: Row) => Item,
  position: (row: Row) => string[],
): { items: Item[]; last: string[] | null } {
  const shown = rows.slice(0, limit);
  const end = shown.at(-1);
  return { items: shown.map(toItem), last: rows.length > limit && end !== undefined ? position(end) : null };
}
