import type { SystemDocument } from "./types.ts";

// Everything in a document has an ID that formulas and characters know it by.
// People give names; the IDs are made from them once and stay.

const LONGEST = 64;
export const ID_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

/** An ID like the name that nothing else has yet. */
export function idFor(name: string, taken: ReadonlySet<string>, otherwise = "part"): string {
  const plain = name
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/^[_0-9]+|_+$/g, "");
  const wanted = (plain === "" ? otherwise : plain).slice(0, LONGEST);
  if (!taken.has(wanted)) return wanted;
  for (let number = 2; ; number += 1) {
    const ending = `_${number}`;
    const id = `${wanted.slice(0, LONGEST - ending.length)}${ending}`;
    if (!taken.has(id)) return id;
  }
}

export const idsOf = (list: readonly { readonly id: string }[]): Set<string> =>
  new Set(list.map(({ id }) => id));

/** The IDs that are taken for the whole document. Attributes, options and inputs have their own. */
export function documentIds(document: SystemDocument): Set<string> {
  const { entities, dice = [], decks = [], referenceData, sheets, expressions } = document;
  const { actions, validations, templates, slots } = document;
  const sections = sheets.flatMap(({ sections }) => sections);
  const elements = sections.flatMap(({ elements }) => elements);
  return new Set(
    [
      ...[entities, dice, decks, referenceData, sheets, sections, elements],
      ...[expressions, actions, validations, templates, slots],
    ].flatMap((list) => list.map(({ id }) => id)),
  );
}
