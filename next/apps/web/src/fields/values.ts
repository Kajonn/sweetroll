import type { ViewFieldConstraintsV1, ViewFieldElementV1Schema } from "@sweetroll/rules/documents";
import { readNumber } from "../design/numbers.ts";
import { formatNumber, texts } from "../i18n/texts.ts";

const t = texts("values", {
  yes: "Yes",
  no: "No",
  none: "–",
  whole: "Type a whole number.",
  number: "Type a number.",
  least: "At least {min}.",
  most: "At most {max}.",
  steps: "In steps of {step}, from {min}.",
  needed: "This is needed.",
  shortest: "At least {count} characters.",
  longest: "At most {count} characters.",
});

type Kind = (typeof ViewFieldElementV1Schema)["static"]["fieldKind"];
export type Value = (typeof ViewFieldElementV1Schema)["static"]["value"];

/** What decides how a value is typed and shown, whatever part of a system it is from. */
export type Shape = ViewFieldConstraintsV1 & { readonly label: string; readonly kind: Kind };

/** What someone typed or chose so far. */
export type Draft = string | boolean | readonly string[];

export const shapeOf = (field: {
  label: string;
  fieldKind: Kind;
  constraints: ViewFieldConstraintsV1;
}): Shape => ({ ...field.constraints, label: field.label, kind: field.fieldKind });

export const isEmpty = (value: unknown): boolean =>
  value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

/** A value in words. */
export function valueText({ options }: Pick<Shape, "options">, value: unknown): string {
  if (isEmpty(value)) return t("none");
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return t(value ? "yes" : "no");
  const named = (id: unknown) => options?.find((option) => option.id === id)?.label ?? String(id);
  return Array.isArray(value) ? value.map(named).join(", ") : named(value);
}

export function draftOf({ kind }: Pick<Shape, "kind">, value: unknown): Draft {
  if (kind === "boolean") return value === true;
  if (kind === "multiChoice") return Array.isArray(value) ? value.map(String) : [];
  return isEmpty(value) ? "" : String(value);
}

export type Read = { readonly value: Value } | { readonly error: string };

/** The value that was typed, or what is wrong with it. */
export function readDraft(shape: Shape, draft: Draft): Read {
  const { kind, required = false } = shape;
  if (typeof draft === "boolean") return { value: draft };
  if (typeof draft !== "string") {
    return required && draft.length === 0 ? { error: t("needed") } : { value: [...draft] };
  }
  if (kind === "integer" || kind === "decimal") return readAmount(shape, draft);
  if (required && draft.trim() === "") return { error: t("needed") };
  if (kind === "singleChoice") return { value: draft === "" ? null : draft };
  const { minLength = 0, maxLength = Number.POSITIVE_INFINITY } = shape;
  if (draft.length < minLength) return { error: t("shortest", { count: minLength }) };
  if (draft.length > maxLength) return { error: t("longest", { count: maxLength }) };
  return { value: draft };
}

function readAmount({ kind, min = -Infinity, max = Infinity, step }: Shape, draft: string): Read {
  const value = readNumber(draft);
  if (value === null || (kind === "integer" && !Number.isInteger(value))) {
    return { error: t(kind === "integer" ? "whole" : "number") };
  }
  if (value < min) return { error: t("least", { min }) };
  if (value > max) return { error: t("most", { max }) };
  const start = Number.isFinite(min) ? min : 0;
  const steps = step ? (value - start) / step : 0;
  if (step && Math.abs(steps - Math.round(steps)) > 1e-9) {
    return { error: t("steps", { step, min: start }) };
  }
  return { value };
}
