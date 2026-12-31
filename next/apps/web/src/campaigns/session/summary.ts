import type { View } from "../../characters/titles.ts";
import { isEmpty, valueText } from "../../fields/values.ts";
import { formatNumber, texts } from "../../i18n/texts.ts";
import { type ActionElement, elementsOf, type ResourceElement } from "../../sync/subject.ts";

const t = texts("characterSummary", {
  fact: "{label} {value}",
  resource: "{label} {current}/{max}",
});

const FACTS = 3;

const once = <Item>(items: readonly Item[], keyOf: (item: Item) => string): Item[] => [
  ...new Map(items.map((item) => [keyOf(item), item])).values(),
];

/** The resources of a sheet, each once. */
export const resourcesOf = (view: View): ResourceElement[] =>
  once(
    elementsOf(view).filter((element) => element.kind === "resource"),
    ({ resourceId }) => resourceId,
  );

/** What a character can do. What it does by itself comes before what its items let it do. */
export const rollsOf = (view: View): ActionElement[] =>
  once(
    elementsOf(view).filter((element) => element.kind === "action"),
    ({ actionId, entryId = "" }) => `${actionId} ${entryId}`,
  ).sort((a, b) => Number(a.entryId !== undefined) - Number(b.entryId !== undefined));

/** The first numbers that the rules work out, such as how hard someone is to hit. */
export const factsOf = (view: View): string[] =>
  elementsOf(view)
    .filter((element) => element.kind === "field" && element.fieldKind === "computed")
    .flatMap((element) =>
      element.kind === "field" && !isEmpty(element.value)
        ? t("fact", { label: element.label, value: valueText(element.constraints, element.value) })
        : [],
    )
    .slice(0, FACTS);

/** The resources in words, for a list where nobody changes them. */
export const resourceText = (view: View): string =>
  resourcesOf(view)
    .slice(0, FACTS)
    .map(({ label, value }) =>
      t("resource", { label, current: formatNumber(value.current), max: formatNumber(value.max) }),
    )
    .join(" · ");
