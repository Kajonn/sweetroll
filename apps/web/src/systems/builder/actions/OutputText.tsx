import { texts } from "../../../i18n/texts.ts";
import { withAction } from "../../document/edit.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import { wordsFor } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import { ComposedField } from "../formula-inputs.tsx";

const t = texts("rollText", {
  label: "What the result says",
  hint: "Players read it with the result. The parts in braces are filled in.",
  add: "Add to the text",
  total: "The total",
  outcome: "The outcome",
  details: "Numbers beside the result",
  choices: "Choices before the roll",
  item: "The item",
  attributes: "Attributes",
});

/** The sentence that players read with a result. */
export function OutputText({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { document, edit } = useBuilder();
  const { outputTemplate, details = [], inputs, outcomes = [] } = action;
  // The text knows an attribute by its name alone, also when it has a highest value.
  const words = wordsFor(document, { kind: "roll", ...place }).flatMap(({ group, source, label }) => {
    if (source.endsWith(".max")) return [];
    return [{ group, label, source: `{${source.replace(/\.current$/, "")}}` }];
  });
  const groups = [
    [t("details"), details.map(({ id, label }) => ({ label, source: `{detail.${id}}` }))],
    [t("choices"), inputs.map(({ id, label }) => ({ label, source: `{inputs.${id}}` }))],
    [t("item"), words.filter(({ group }) => group === "item")],
    [t("attributes"), words.filter(({ group }) => group === "attributes")],
  ] as const;
  return (
    <ComposedField
      label={t("label")}
      hint={t("hint")}
      add={t("add")}
      value={outputTemplate}
      maxLength={2000}
      onChange={(outputTemplate) =>
        edit(
          (document) =>
            withAction(document, place, (action) =>
              action.kind === "roll" ? { ...action, outputTemplate } : action,
            ),
          `${place.templateId} ${place.actionId} text`,
        )
      }
    >
      <option value="{total}">{t("total")}</option>
      {outcomes.length > 0 && <option value="{outcome}">{t("outcome")}</option>}
      {groups.map(
        ([name, parts]) =>
          parts.length > 0 && (
            <optgroup key={name} label={name}>
              {parts.map(({ label, source }) => (
                <option key={source} value={source}>
                  {label}
                </option>
              ))}
            </optgroup>
          ),
      )}
    </ComposedField>
  );
}
