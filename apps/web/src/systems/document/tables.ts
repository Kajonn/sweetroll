import { children, type ExpressionAstV1, parse, renderExpression } from "@sweetroll/rules/formula";
import { changed, without } from "./edit.ts";
import { documentIds, idFor, idsOf } from "./ids.ts";
import type { Dataset, Field, SystemDocument, ValueType } from "./types.ts";
import { formulaUses } from "./uses.ts";
import { nameOfUse, optionsOf } from "./words.ts";

// Tables: lists to choose from, values that formulas look up, and characters
// that are ready to play. Only a table for formulas declares its columns; the
// columns of the others are what their rows have.

export type Value = Dataset["records"][number]["values"][string];
export type Column = {
  readonly id: string;
  readonly label: string;
  readonly type: ValueType;
  /** What a row has that says nothing. */
  readonly start: Value;
  /** For ready-made characters: what can be chosen. */
  readonly options?: readonly { readonly id: string; readonly label: string }[];
  /** Formulas find a row by it. */
  readonly isKey: boolean;
};

const START: Record<ValueType, Value> = { number: 0, text: "", boolean: false };

const tableOf = (document: SystemDocument, tableId: string): Dataset | undefined =>
  document.referenceData.find(({ id }) => id === tableId);

export const withTable = (
  document: SystemDocument,
  tableId: string,
  change: (table: Dataset) => Dataset,
): SystemDocument => ({ ...document, referenceData: changed(document.referenceData, tableId, change) });

/** What a row of ready-made characters can say of an attribute. */
function columnOfField(document: SystemDocument, field: Field): Column | undefined {
  const { id, label } = field;
  const column = (type: ValueType, start: Value) => ({ id, label, type, start, isKey: false });
  switch (field.kind) {
    case "text":
      return column("text", field.default);
    case "integer":
    case "decimal":
      return column("number", field.default);
    case "boolean":
      return column("boolean", field.default);
    case "resource":
      return column("number", field.default.max);
    case "singleChoice":
      return { ...column("text", null), options: optionsOf(document, field) };
    default:
      return undefined;
  }
}

/** The attributes that the ready-made characters of a table can have. */
export const attributesOf = (document: SystemDocument, tableId: string): Column[] =>
  document.entities
    .filter(({ presetsFrom }) => presetsFrom === tableId)
    .flatMap(({ fields }) => fields.flatMap((field) => columnOfField(document, field) ?? []));

function typeOfValues(values: readonly Value[]): ValueType {
  const types = new Set(values.filter((value) => value !== null).map((value) => typeof value));
  const [only] = types.size === 1 ? types : [];
  return only === "number" || only === "boolean" ? only : "text";
}

/** A column has only an ID, which is made from the name that it was given. */
const nameOf = (id: string): string => `${id.charAt(0).toUpperCase()}${id.slice(1)}`.replaceAll("_", " ");

export function columnsOf(document: SystemDocument, tableId: string): Column[] {
  const table = tableOf(document, tableId);
  if (table === undefined) return [];
  const { columns, keyColumn, records } = table;
  const known = attributesOf(document, tableId);
  const ids = columns
    ? Object.keys(columns)
    : [...new Set(records.flatMap(({ values }) => Object.keys(values)))];
  return ids.map((id) => {
    const type = columns?.[id] ?? typeOfValues(records.map(({ values }) => values[id] ?? null));
    const attribute = known.find((column) => column.id === id);
    return attribute ?? { id, label: nameOf(id), type, start: START[type], isKey: id === keyColumn };
  });
}

function converted(value: Value | undefined, type: ValueType): Value {
  if (value === null || value === undefined) return START[type];
  if (type === "text") return String(value);
  if (type === "boolean") return value === true || value === "true";
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

const isDifferentInAll = ({ records }: Dataset, columnId: string): boolean =>
  new Set(records.map(({ values }) => values[columnId])).size === records.length;

/** Something that no other row has in the column that rows are found by. */
function newKey({ records }: Dataset, columnId: string, type: ValueType, rowId: string): Value {
  if (type === "text") return rowId;
  if (type === "boolean") return !records.some(({ values }) => values[columnId] === true);
  const numbers = records.map(({ values }) => Number(values[columnId])).filter(Number.isFinite);
  return Math.max(0, ...numbers) + 1;
}

/** What a new table is for. */
export type TableUse =
  | { readonly kind: "list" | "lookup" }
  | { readonly kind: "ready"; readonly entityId: string };

/** Adds a table with a first row, and the columns that its use needs. */
export function addTable(
  document: SystemDocument,
  { name, row, use }: { name: string; row: string; use: TableUse },
): { document: SystemDocument; tableId: string } {
  const tableId = idFor(name, documentIds(document), "table");
  const record = { id: idFor(row, new Set(), "row"), label: row, values: {} };
  const table: Dataset = { id: tableId, label: name, records: [record] };
  let next: SystemDocument = { ...document, referenceData: [...document.referenceData, table] };
  if (use.kind === "ready")
    next = {
      ...next,
      entities: changed(next.entities, use.entityId, (entity) => ({ ...entity, presetsFrom: tableId })),
    };
  return { document: use.kind === "lookup" ? withLookup(next, tableId, true) : next, tableId };
}

export function addRow(
  document: SystemDocument,
  tableId: string,
  name: string,
): { document: SystemDocument; rowId: string } {
  const table = tableOf(document, tableId);
  const rowId = idFor(name, idsOf(table?.records ?? []), "row");
  const next = withTable(document, tableId, (table) => {
    const { columns = {}, keyColumn = "" } = table;
    const values = Object.fromEntries(
      Object.entries(columns).map(([id, type]) => [
        id,
        id === keyColumn ? newKey(table, id, type, rowId) : START[type],
      ]),
    );
    return { ...table, records: [...table.records, { id: rowId, label: name, values }] };
  });
  return { document: next, rowId };
}

export const withRow = (
  document: SystemDocument,
  tableId: string,
  rowId: string,
  change: (row: Dataset["records"][number]) => Dataset["records"][number],
): SystemDocument =>
  withTable(document, tableId, (table) => ({ ...table, records: changed(table.records, rowId, change) }));

/** Takes a row away. What was chosen from the start by it starts empty. */
export function removeRow(document: SystemDocument, tableId: string, rowId: string): SystemDocument {
  const clear = <One extends { fields: Field[] }>(one: One): One => ({
    ...one,
    fields: one.fields.map((field): Field => {
      if (field.kind === "singleChoice" && field.optionsFrom === tableId && field.default === rowId)
        return { ...field, default: null };
      if (field.kind === "multiChoice" && field.optionsFrom === tableId && field.default.includes(rowId))
        return { ...field, default: field.default.filter((id) => id !== rowId) };
      return field;
    }),
  });
  return {
    ...withTable(document, tableId, (table) => ({ ...table, records: without(table.records, rowId) })),
    entities: document.entities.map(clear),
    templates: document.templates.map(clear),
  };
}

/** Sets one value. A row of ready-made characters can leave it as every character has it. */
export const setValue = (
  document: SystemDocument,
  tableId: string,
  rowId: string,
  columnId: string,
  value: Value,
): SystemDocument =>
  withRow(document, tableId, rowId, (row) => ({ ...row, values: { ...row.values, [columnId]: value } }));

const withColumn = (table: Dataset, id: string, type: ValueType, value: Value): Dataset => ({
  ...table,
  ...(table.columns && { columns: { ...table.columns, [id]: type } }),
  records: table.records.map((row) => ({ ...row, values: { ...row.values, [id]: value } })),
});

export function addColumn(
  document: SystemDocument,
  tableId: string,
  { name, type }: { name: string; type: ValueType },
): { document: SystemDocument; columnId: string } {
  const taken = new Set(columnsOf(document, tableId).map(({ id }) => id));
  const columnId = idFor(name, taken, "column");
  const next = withTable(document, tableId, (table) => withColumn(table, columnId, type, START[type]));
  return { document: next, columnId };
}

/** Lets ready-made characters differ in an attribute. They all start as any other character. */
export const addAttribute = (document: SystemDocument, tableId: string, column: Column): SystemDocument =>
  withTable(document, tableId, (table) => withColumn(table, column.id, column.type, column.start));

export function removeColumn(document: SystemDocument, tableId: string, columnId: string): SystemDocument {
  return withTable(document, tableId, (table) => {
    const drop = <Of>(values: Record<string, Of>): Record<string, Of> => {
      const { [columnId]: _, ...rest } = values;
      return rest;
    };
    const { columns, keyColumn, ...rest } = table;
    const next = {
      ...rest,
      records: rest.records.map((row) => ({ ...row, values: drop(row.values) })),
    };
    const left = columns && drop(columns);
    const [first] = Object.keys(left ?? {});
    // Without a column there is nothing to look up.
    if (left === undefined || first === undefined) return next;
    const key =
      keyColumn === columnId
        ? (Object.keys(left).find((id) => isDifferentInAll(next, id)) ?? first)
        : (keyColumn ?? first);
    return { ...next, columns: left, keyColumn: key };
  });
}

export const changeColumnType = (
  document: SystemDocument,
  tableId: string,
  columnId: string,
  type: ValueType,
): SystemDocument =>
  withTable(document, tableId, (table) => ({
    ...table,
    ...(table.columns && { columns: { ...table.columns, [columnId]: type } }),
    records: table.records.map((row) => ({
      ...row,
      values: { ...row.values, [columnId]: converted(row.values[columnId], type) },
    })),
  }));

/** Every place in a formula that names a column of a table. */
function lookupsIn(ast: ExpressionAstV1, tableId: string) {
  const found: Extract<ExpressionAstV1, { kind: "stringLiteral" }>[] = [];
  const look = (node: ExpressionAstV1): void => {
    if (node.kind === "call" && (node.function === "lookup" || node.function === "lookupBand")) {
      const [table, , column] = node.arguments;
      if (table?.kind === "stringLiteral" && table.value === tableId && column?.kind === "stringLiteral")
        found.push(column);
    }
    for (const child of children(node)) look(child);
  };
  look(ast);
  return found;
}

/** Gives a column another name, also in the formulas that look it up. */
export function renameColumn(
  document: SystemDocument,
  tableId: string,
  { from, to }: { from: string; to: string },
): SystemDocument {
  const rename = <Of>(values: Record<string, Of>): Record<string, Of> =>
    Object.fromEntries(Object.entries(values).map(([id, value]) => [id === from ? to : id, value]));
  const next = withTable(document, tableId, (table) => ({
    ...table,
    ...(table.columns && { columns: rename(table.columns) }),
    ...(table.keyColumn === from && { keyColumn: to }),
    records: table.records.map((row) => ({ ...row, values: rename(row.values) })),
  }));
  const expressions = document.expressions.map((expression) => {
    if (!expression.source.includes(`"${from}"`)) return expression;
    const parsed = parse(expression.source);
    if (!parsed.ok) return expression;
    const named = lookupsIn(parsed.ast, tableId).filter(({ value }) => value === from);
    if (named.length === 0) return expression;
    for (const column of named) column.value = to;
    return { ...expression, source: renderExpression(parsed.ast) };
  });
  return { ...next, expressions };
}

/**
 * Lets formulas look values up in a table, or not any more. Then every row has
 * a value in every column, and one column in which all rows differ.
 */
export function withLookup(document: SystemDocument, tableId: string, on: boolean): SystemDocument {
  const known = columnsOf(document, tableId);
  return withTable(document, tableId, (table) => {
    const { columns: _, keyColumn: __, ...rest } = table;
    if (!on) return rest;
    const full: Dataset = {
      ...rest,
      records: rest.records.map((row) => ({
        ...row,
        values: Object.fromEntries(known.map(({ id, type }) => [id, converted(row.values[id], type)])),
      })),
    };
    const columns = Object.fromEntries(known.map(({ id, type }) => [id, type]));
    const key = known.find(({ id }) => isDifferentInAll(full, id))?.id;
    if (key !== undefined) return { ...full, columns, keyColumn: key };
    const number = idFor("number", new Set(Object.keys(columns)));
    return {
      ...full,
      columns: { [number]: "number", ...columns },
      keyColumn: number,
      records: full.records.map((row, index) => ({ ...row, values: { [number]: index + 1, ...row.values } })),
    };
  });
}

/** The names of what uses a table. */
export function usersOfTable(document: SystemDocument, tableId: string): string[] {
  const uses = formulaUses(document);
  const owners = [...document.entities, ...document.templates];
  const choices = owners.flatMap(({ label: owner, fields }) =>
    fields
      .filter((field) => "optionsFrom" in field && field.optionsFrom === tableId)
      .map(({ label }) => `${owner}: ${label}`),
  );
  const formulas = document.expressions
    .filter(({ source }) => new RegExp(`\\blookup(?:Band)?\\(\\s*"${tableId}"`).test(source))
    .flatMap(({ id }) => (uses.get(id) ?? []).map((use) => nameOfUse(document, use)));
  const names = [
    ...choices,
    ...document.entities.filter(({ presetsFrom }) => presetsFrom === tableId).map(({ label }) => label),
    ...(document.decks ?? []).filter(({ datasetId }) => datasetId === tableId).map(({ label }) => label),
    ...formulas,
  ];
  return [...new Set(names)].filter((name) => name !== "");
}
