import type { After } from "../platform/pages.ts";
import { isStorable } from "../platform/storable-text.ts";
import { HttpError } from "./errors.ts";

// A cursor is the sort values of the last row of a page. Clients send it back
// as it is; the values are checked, because PostgreSQL refuses to compare a
// time with something that is not one.

export type SortKind = "text" | "time" | "uuid";

const IS: Record<SortKind, (value: string) => boolean> = {
  text: isStorable,
  time: (value) => /^\d{4}-\d{2}-\d{2}T[\d:.]{8,15}Z$/.test(value) && !Number.isNaN(Date.parse(value)),
  uuid: (value) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value),
};

export const encodeCursor = (last: readonly string[] | null): string | null =>
  last && Buffer.from(JSON.stringify(last)).toString("base64url");

export function decodeCursor(cursor: string | undefined, kinds: readonly SortKind[]): string[] | undefined {
  if (cursor === undefined) return undefined;
  let values: unknown;
  try {
    values = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    values = undefined;
  }
  const valid =
    Array.isArray(values) &&
    values.length === kinds.length &&
    kinds.every((kind, index) => typeof values[index] === "string" && IS[kind](values[index] as string));
  if (!valid) throw new HttpError("bad_request", "The cursor is not one that this list gave.");
  return values as string[];
}

const DEFAULT_PAGE = 25;

/** The page that a query asks for, of a list in the order of an ID. */
export const idPage = (query: { limit?: number; cursor?: string }): After => ({
  limit: query.limit ?? DEFAULT_PAGE,
  after: decodeCursor(query.cursor, ["uuid"]),
});

/** The page that a query asks for, of a list whose cursor is the ID of the last thing shown. */
export const lastIdPage = (query: { limit?: number; cursor?: string }): After => ({
  limit: query.limit ?? DEFAULT_PAGE,
  after: query.cursor === undefined ? undefined : [query.cursor],
});

/** The page that a query asks for, of a list in the order of a time and an ID. */
export const timePage = (query: { limit?: number; cursor?: string }): After => ({
  limit: query.limit ?? DEFAULT_PAGE,
  after: decodeCursor(query.cursor, ["time", "uuid"]),
});
